// Two-instance check. Start two API instances sharing Postgres + Redis, then:
//   node test/scale.mjs http://localhost:4101 http://localhost:4102
import WebSocket from 'ws';
const [a = 'http://localhost:4101', b = 'http://localhost:4102'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const call = async (base, path, body, token) =>
  (await fetch(base + '/api' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) }));

const open = (base) => {
  const got = [];
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?matchId=demo&since=0');
  ws.on('message', (d) => got.push(JSON.parse(d)));
  return { ws, got };
};
const one = open(a), two = open(b);
await sleep(6000);
const { token } = await (await call(a, '/auth/signup', { email: `s${Date.now()}@x.dev`, password: 'secret123', name: 'Scale' })).json();
const statuses = [];
for (let i = 0; i < 6; i++) statuses.push((await call(i % 2 ? a : b, '/matches/demo/chat', { text: `hello ${i}` }, token)).status);
await sleep(1500);
for (const [name, c] of [['A', one], ['B', two]]) {
  const seqs = c.got.filter((m) => m.type === 'ball').map((m) => m.seq);
  seqs.forEach((s, i) => s !== i + 1 && fail(`${name} has a gap or duplicate at ${s}`));
  if (seqs.length < 5) fail(`${name} got only ${seqs.length} balls`);
  const chats = c.got.filter((m) => m.type === 'chat').length;
  if (chats !== 5) fail(`${name} saw ${chats} chat messages, expected 5`);
  console.log(name, 'balls', seqs.length, 'chats', chats);
}
if (statuses.join() !== '201,201,201,201,201,429') fail(`shared rate limit: ${statuses}`);
console.log('PASS: single simulator, both instances in sync, shared rate limit');
process.exit(0);
