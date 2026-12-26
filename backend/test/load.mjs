// The "50 fans" check against any running server, including your live link:
//   node test/load.mjs https://your-app.onrender.com
import WebSocket from 'ws';

const base = (process.argv[2] ?? 'http://localhost:4000').replace(/\/$/, '');
const FANS = 50, SECONDS = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const latestSeq = async () => (await (await fetch(`${base}/api/matches`)).json()).matches[0].seq;

const seen = new Map(); // seq -> arrival times
function fan(since) {
  const f = { seqs: [], last: since };
  f.ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`);
  f.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type !== 'ball') return;
    f.seqs.push(m.seq);
    f.last = m.seq;
    if (!seen.has(m.seq)) seen.set(m.seq, []);
    seen.get(m.seq).push(performance.now());
  });
  f.ws.on('error', (e) => console.error('socket:', e.message));
  return f;
}

const start = await latestSeq();
const fans = Array.from({ length: FANS }, () => fan(start));
console.log(`${FANS} fans connected to ${base}; listening for ${SECONDS}s`);
await sleep(SECONDS * 500);
// Ten fans lose their network for 6 seconds, then rejoin with their last seq.
const dropped = fans.splice(0, 10);
dropped.forEach((f) => f.ws.close());
await sleep(6000);
const rejoined = dropped.map((f) => ({ before: f, after: fan(f.last) }));
await sleep(SECONDS * 500);

const problems = [];
const inOrder = (seqs, from) => seqs.every((s, i) => s === from + 1 + i);
fans.forEach((f, i) => inOrder(f.seqs, start) || problems.push(`fan ${i} has a gap or duplicate`));
rejoined.forEach(({ before, after }, i) => inOrder(after.seqs, before.last) || problems.push(`rejoined fan ${i} missed a ball`));
const end = Math.min(...fans.map((f) => f.last));
const spreads = [...seen].filter(([s, t]) => s > start + 1 && s <= end && t.length >= 40)
  .map(([, t]) => { const sorted = t.slice(0, 40).sort((a, b) => a - b); return sorted.at(-1) - sorted[0]; });
const worst = Math.round(Math.max(0, ...spreads));
console.log(`balls delivered: ${end - start}, slowest fan behind fastest: ${worst}ms`);
if (end - start < SECONDS / 3) problems.push('fewer than one ball every 3 seconds');
if (worst > 1000) problems.push('spread over 1s');
console.log(problems.length ? `FAIL\n${problems.join('\n')}` : 'PASS: every fan got every ball, and reconnects replayed cleanly');
process.exit(problems.length ? 1 : 0);
