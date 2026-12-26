import { useCallback, useEffect, useRef, useState } from 'react';
import { api, store, wsUrl } from './api';
import type { Ball, ChatMessage, MatchInfo, MatchState, Summary } from './types';

export type Status = 'connecting' | 'live' | 'reconnecting' | 'offline';
interface Snapshot { match: MatchInfo; state: MatchState; balls: Ball[]; summaries: Summary[]; savedAt: number }
const CACHE = 'kb:snapshot';
const KEEP = 180;

/** Newest first, unique by seq. */
function merge(old: Ball[], incoming: Ball[]) {
  const bySeq = new Map(old.map((b) => [b.seq, b]));
  for (const b of incoming) bySeq.set(b.seq, b);
  return [...bySeq.values()].sort((a, b) => b.seq - a.seq).slice(0, KEEP);
}

export function useMatch() {
  const [cached] = useState(() => store.get<Snapshot>(CACHE));
  const [match, setMatch] = useState(cached?.match ?? null);
  const [state, setState] = useState(cached?.state ?? null);
  const [balls, setBalls] = useState<Ball[]>(cached?.balls ?? []);
  const [summaries, setSummaries] = useState<Summary[]>(cached?.summaries ?? []);
  const [chat, setChat] = useState<ChatMessage[] | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [watching, setWatching] = useState(0);
  const [caughtUp, setCaughtUp] = useState(0);
  const [latest, setLatest] = useState<Ball | null>(null);
  const [scoreVersion, setScoreVersion] = useState(0);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [bursts, setBursts] = useState<{ key: number; reaction: string }[]>([]);
  const burstKey = useRef(0);
  const lastSeq = useRef<number | null>(null);

  const addChat = useCallback((m: ChatMessage) =>
    setChat((c) => ((c ?? []).some((x) => x.id === m.id) ? c : [...(c ?? []), m].slice(-100))), []);

  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let timer = 0;
    let backoff = 500;
    let replaying = true;
    let connectedBefore = false;

    async function snapshot() {
      const data = await api<Omit<Snapshot, 'savedAt'>>('/matches/demo');
      setMatch(data.match);
      setState(data.state);
      setSummaries(data.summaries);
      setBalls([...data.balls].reverse());
      lastSeq.current = data.state.seq;
      setError('');
    }
    const loadChat = () => api<{ messages: ChatMessage[] }>('/matches/demo/chat').then((d) => setChat(d.messages)).catch(() => {});

    async function connect() {
      if (closed) return;
      window.clearTimeout(timer);
      try {
        if (lastSeq.current === null) await snapshot();
      } catch (e) {
        setError((e as Error).message);
        return retry();
      }
      if (closed) return;
      replaying = true;
      ws = new WebSocket(wsUrl(lastSeq.current));
      ws.onopen = () => { backoff = 500; setStatus('live'); setError(''); void loadChat(); };
      ws.onclose = () => { if (!closed) retry(); };
      ws.onmessage = (event) => {
        const m = JSON.parse(event.data);
        switch (m.type) {
          case 'ball':
            lastSeq.current = Math.max(lastSeq.current ?? 0, m.seq);
            setBalls((b) => merge(b, [m]));
            if (!replaying) setLatest(m);
            break;
          case 'caughtup':
            if (m.count && connectedBefore) setCaughtUp(m.count);
            connectedBefore = true;
            break;
          case 'state':
            replaying = false;
            // The server was reset: our history no longer matches, so start over.
            if (m.state.seq < (lastSeq.current ?? 0) - 5) { lastSeq.current = null; ws?.close(); break; }
            setState(m.state);
            break;
          case 'commentary':
            setBalls((list) => list.map((b) => (b.seq === m.seq ? { ...b, commentary: m.text, commentarySource: 'ai' } : b)));
            break;
          case 'chat': addChat(m.message); break;
          case 'summary': setSummaries((s) => [m.summary, ...s].slice(0, 2)); break;
          case 'leaderboard': setScoreVersion((v) => v + 1); break;
          case 'reaction': {
            const key = ++burstKey.current;
            setBursts((b) => [...b.slice(-14), { key, reaction: m.reaction }]);
            window.setTimeout(() => setBursts((b) => b.filter((x) => x.key !== key)), 1800);
            break;
          }
          case 'presence': setWatching(m.watching); break;
        }
      };
    }
    function retry() {
      setStatus(navigator.onLine ? 'reconnecting' : 'offline');
      window.clearTimeout(timer);
      timer = window.setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, 8000);
    }
    const online = () => { backoff = 500; if (!ws || ws.readyState === WebSocket.CLOSED) void connect(); };
    const offline = () => { setStatus('offline'); ws?.close(); };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    lastSeq.current = null;
    void connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      ws?.close();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  }, [addChat, attempt]);

  // Keep the last scorecard on the device for offline reading.
  useEffect(() => {
    if (match && state) store.set(CACHE, { match, state, balls: balls.slice(0, 40), summaries, savedAt: Date.now() });
  }, [match, state, balls, summaries]);

  useEffect(() => {
    if (!caughtUp) return;
    const t = window.setTimeout(() => setCaughtUp(0), 4000);
    return () => window.clearTimeout(t);
  }, [caughtUp]);

  return { bursts, match, state, balls, summaries, chat, addChat, status, watching, caughtUp, latest, scoreVersion, error, retryNow: () => setAttempt((a) => a + 1) };
}
