import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';

Object.assign(process.env, {
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? '', DATA_DIR: 'memory', REDIS_URL: '',
  GEMINI_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '',
  BALL_INTERVAL_MS: '150', JWT_SECRET: 'test-secret-test-secret',
  ADMIN_EMAIL: 'admin@test.dev', ADMIN_PASSWORD: 'admin-pass-123',
});

let base = '';
let app: { server: import('node:http').Server; stop(): Promise<void> };
before(async () => {
  app = await (await import('../src/app.js')).createApp();
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => app.stop());

async function api(path: string, body?: unknown, token?: string) {
  const res = await fetch(`http://${base}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const signup = async () => (await api('/auth/signup', { email: `fan${++n}@test.dev`, password: 'secret123', name: `Fan ${n}` })).body.token as string;

function listen(since?: number) {
  const messages: any[] = [];
  const ws = new WebSocket(`ws://${base}/ws?matchId=demo${since === undefined ? '' : `&since=${since}`}`);
  ws.on('message', (d) => messages.push({ ...JSON.parse(String(d)), receivedAt: Date.now() }));
  return { ws, balls: () => messages.filter((m) => m.type === 'ball') };
}

test('health', async () => {
  assert.deepEqual((await api('/health')).body, { status: 'ok' });
});

test('signup, login and server-enforced roles', async () => {
  const signupRes = await api('/auth/signup', { email: 'A@Test.dev', password: 'secret123', name: 'A', role: 'admin' });
  assert.equal(signupRes.body.user.role, 'fan', 'role cannot be chosen by the client');
  assert.ok((await api('/auth/login', { email: 'a@test.dev', password: 'secret123' })).body.token);
  assert.equal((await api('/auth/login', { email: 'a@test.dev', password: 'nope-nope' })).status, 401);
  assert.equal((await api('/auth/signup', { email: 'a@test.dev', password: 'secret123', name: 'A' })).status, 409);
  assert.equal((await api('/matches/demo/simulate', {})).status, 401);
  assert.equal((await api('/matches/demo/simulate', {}, signupRes.body.token)).status, 403);
  const admin = await api('/auth/login', { email: 'admin@test.dev', password: 'admin-pass-123' });
  const forced = await api('/matches/demo/simulate', { count: 2, outcome: 'six' }, admin.body.token);
  assert.equal(forced.status, 200);
  assert.equal(forced.body.balls.length, 2);
});

test('matches and balls?since=', async () => {
  assert.equal((await api('/matches')).body.matches[0].id, 'demo');
  await sleep(600);
  const all = (await api('/matches/demo/balls?since=0')).body.balls;
  assert.ok(all.length >= 3);
  all.forEach((b: any, i: number) => assert.equal(b.seq, i + 1));
  assert.ok(all.every((b: any) => b.commentary));
  const tail = (await api(`/matches/demo/balls?since=${all[1].seq}`)).body.balls;
  assert.equal(tail[0].seq, all[1].seq + 1);
});

test('WebSocket: live fan-out, then a reconnect replays every missed ball in order', async () => {
  const a = listen(0), b = listen();
  await sleep(800);
  const last = a.balls().at(-1).seq;
  a.ws.close();
  await sleep(700);
  const again = listen(last);
  await sleep(700);
  const seqs = again.balls().map((m) => m.seq);
  assert.ok(seqs.length >= 6);
  seqs.forEach((s, i) => assert.equal(s, last + 1 + i, 'no gaps, no duplicates'));
  assert.ok(b.balls().length >= 5);
  for (const m of b.balls()) assert.ok(m.receivedAt - Date.parse(m.at) < 1000, 'delivered within 1s');
  b.ws.close(); again.ws.close();
});

test('predictions: lock, one per over, scoring and leaderboard', async () => {
  const token = await signup();
  const state = (await api('/matches/demo')).body.state;
  // Two overs ahead so the ball loop cannot lock it mid-test.
  const next = state.nextPrediction;
  const pick = { innings: next.innings, over: next.over + 1, bucket: '6-10' };
  const [first, second] = [await api('/matches/demo/predictions', pick, token), await api('/matches/demo/predictions', pick, token)];
  assert.equal(first.status, 201);
  assert.equal(second.status, 409);
  const current = state.innings.at(-1);
  assert.equal((await api('/matches/demo/predictions', { innings: current.number, over: current.overs.at(-1).over, bucket: '0-5' }, token)).status, 409);
  assert.equal((await api('/matches/demo/predictions', { ...pick, bucket: '99' }, token)).status, 400);
  assert.equal((await api('/matches/demo/predictions', pick)).status, 401);

  const admin = (await api('/auth/login', { email: 'admin@test.dev', password: 'admin-pass-123' })).body.token;
  await api('/matches/demo/simulate', { count: 30, outcome: 'one' }, admin);
  const mine = (await api('/matches/demo/predictions/me', undefined, token)).body.predictions[0];
  assert.ok([0, 3, 10].includes(mine.points), `scored after the over: ${mine.points}`);
  const board = (await api('/matches/demo/leaderboard')).body.leaderboard;
  assert.ok(board.some((r: any) => r.points === mine.points));
});

test('chat: delivery, moderation 422 and rate limit 429', async () => {
  const token = await signup();
  const socket = listen();
  await sleep(200);
  assert.equal((await api('/matches/demo/chat', { text: 'What a shot!' }, token)).status, 201);
  assert.equal((await api('/matches/demo/chat', { text: 'you stupid idiot' }, token)).status, 422);
  for (let i = 0; i < 3; i++) assert.equal((await api('/matches/demo/chat', { text: `go ${i}` }, token)).status, 201);
  assert.equal((await api('/matches/demo/chat', { text: 'one too many' }, token)).status, 429);
  await sleep(100);
  socket.ws.close();
});

test('ask', async () => {
  const token = await signup();
  const ok = await api('/matches/demo/ask', { question: 'who is the top scorer?' }, token);
  assert.match(ok.body.answer, /top scorer/i);
  const no = await api('/matches/demo/ask', { question: 'Will it rain tomorrow?' }, token);
  assert.match(no.body.answer, /can't answer/i);
});

test('a long history replays completely', async () => {
  const admin = (await api('/auth/login', { email: 'admin@test.dev', password: 'admin-pass-123' })).body.token;
  for (let i = 0; i < 20; i++) await api('/matches/demo/simulate', { count: 30 }, admin);
  const client = listen(0);
  await sleep(2500);
  const seqs = client.balls().map((m) => m.seq);
  assert.ok(seqs.length > 600, `got ${seqs.length}`);
  seqs.forEach((s, i) => assert.equal(s, i + 1));
  client.ws.close();
});

test('crowd reactions reach other fans', async () => {
  const token = await signup();
  const messages: any[] = [];
  const ws = new WebSocket(`ws://${base}/ws?matchId=demo`);
  ws.on('message', (d) => messages.push(JSON.parse(String(d))));
  await sleep(200);
  assert.equal((await api('/matches/demo/react', { reaction: 'fire' }, token)).status, 202);
  assert.equal((await api('/matches/demo/react', { reaction: '<script>' }, token)).status, 400);
  await sleep(100);
  assert.ok(messages.some((m) => m.type === 'reaction' && m.reaction === 'fire'));
  ws.close();
});

test('50 fans receive every ball, in order, within a second', async () => {
  const since = (await api('/matches')).body.matches[0].seq;
  const fans = Array.from({ length: 50 }, () => listen(since));
  await sleep(1500);
  for (const fan of fans) {
    const balls = fan.balls();
    assert.ok(balls.length >= 6);
    balls.forEach((b, i) => assert.equal(b.seq, since + 1 + i));
    for (const b of balls.slice(2)) assert.ok(b.receivedAt - Date.parse(b.at) < 1000);
    fan.ws.close();
  }
});
