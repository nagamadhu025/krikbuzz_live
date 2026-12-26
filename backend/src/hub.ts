import type { Server } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { Bus, Message } from './bus.js';
import type { Db } from './db.js';
import { ballsSince, MATCH_ID, type MatchService } from './match.js';
import { stateView } from './engine/state.js';

interface Client { ws: WebSocket; live: boolean; buffer: Message[]; lastSent: number; alive: boolean }

export function createHub(server: Server, bus: Bus, db: Db) {
  const clients = new Set<Client>();
  const presence = new Map<string, { count: number; at: number }>();
  let service: MatchService;
  let lastSeq = 0;
  // Kept from the bus so 50 fans joining at once don't queue behind the ball loop.
  let latestState: Message | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  function send(c: Client, m: Message, raw = JSON.stringify(m)) {
    if (c.ws.readyState !== WebSocket.OPEN) return;
    // A client that can't keep up is dropped; it reconnects with `since` and catches up.
    if (c.ws.bufferedAmount > 4_000_000) return c.ws.terminate();
    if (m.type === 'ball') {
      if ((m.seq as number) <= c.lastSent) return;
      c.lastSent = m.seq as number;
    }
    c.ws.send(raw);
  }

  function broadcast(m: Message) {
    const raw = JSON.stringify(m);
    for (const c of clients) c.live ? send(c, m, raw) : c.buffer.push(m);
  }

  async function deliver(m: Message) {
    if (m.type === 'presence-part') {
      presence.set(m.instance as string, { count: m.count as number, at: Date.now() });
      return;
    }
    if (m.type === 'ball') {
      const seq = m.seq as number;
      // Across instances a ball can arrive early; fill the hole from storage first.
      if (lastSeq && seq > lastSeq + 1) {
        for (const missed of await ballsSince(db, lastSeq)) if (missed.seq < seq) broadcast(missed);
      }
      lastSeq = Math.max(lastSeq, seq);
    }
    if (m.type === 'state') latestState = m;
    broadcast(m);
  }
  bus.subscribe((m) => { chain = chain.then(() => deliver(m)).catch((e) => console.error('[hub]', e.message)); });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/ws' || url.searchParams.get('matchId') !== MATCH_ID) {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => void connect(ws, url.searchParams.get('since')));
  });

  async function connect(ws: WebSocket, sinceParam: string | null) {
    const since = sinceParam !== null && /^\d+$/.test(sinceParam) ? Number(sinceParam) : null;
    const c: Client = { ws, live: false, buffer: [], lastSent: since ?? 0, alive: true };
    // Register before reading history so nothing can fall between replay and live.
    clients.add(c);
    ws.on('close', () => clients.delete(c));
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => (c.alive = true));
    try {
      if (since !== null) {
        let cursor = since, count = 0;
        // Page through history so a long replay never sits in memory all at once.
        while (ws.readyState === WebSocket.OPEN) {
          const page = await ballsSince(db, cursor, 500);
          if (!page.length) break;
          for (const ball of page.slice(0, -1)) send(c, ball);
          const last = page[page.length - 1];
          c.lastSent = last.seq;
          await new Promise((done) => ws.send(JSON.stringify(last), done));
          cursor = last.seq;
          count += page.length;
          if (page.length < 500) break;
        }
        send(c, { type: 'caughtup', matchId: MATCH_ID, count });
      }
      send(c, latestState ?? { type: 'state', matchId: MATCH_ID, state: stateView(await service.current()) });
      c.live = true;
      for (const m of c.buffer.splice(0)) send(c, m);
    } catch (e) {
      console.error('[hub] connect', (e as Error).message);
      ws.close(1011);
    }
  }

  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      c.ws.ping();
    }
  }, 30_000);

  const counter = setInterval(() => {
    void bus.publish({ type: 'presence-part', matchId: MATCH_ID, instance: bus.instanceId, count: clients.size });
    let total = 0;
    for (const [id, p] of presence) Date.now() - p.at > 10_000 ? presence.delete(id) : (total += p.count);
    broadcast({ type: 'presence', matchId: MATCH_ID, watching: total });
  }, 3000);

  return {
    attach(s: MatchService) { service = s; },
    viewers: () => clients.size + [...presence.values()].reduce((a, p) => a + p.count, 0),
    close() {
      clearInterval(heartbeat);
      clearInterval(counter);
      for (const c of clients) c.ws.terminate();
      wss.close();
    },
  };
}
