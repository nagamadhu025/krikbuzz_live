import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// A stand-in OpenAI-compatible server, including a model that makes numbers up.
let server: Server;
before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const [system, user] = JSON.parse(raw).messages.map((m: { content: string }) => m.content);
      const content = system.includes('commentator')
        ? JSON.stringify(JSON.parse(user).map((b: { seq: number }) => ({ seq: b.seq, text: b.seq === 2 ? 'That is his 999th run!' : 'Crisply played into the gap.' })))
        : system.includes('moderate') ? JSON.stringify({ abusive: user.includes('subtle insult') })
        : system.includes('Classify') ? JSON.stringify({ intent: 'top_scorer' })
        : 'A blazing 500 run effort.';
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  Object.assign(process.env, {
    LLM_PROVIDER: 'groq', GROQ_API_KEY: 'test', GEMINI_API_KEY: '', OPENROUTER_API_KEY: '',
    LLM_BASE_URL: `http://localhost:${(server.address() as AddressInfo).port}`, LLM_COMMENTARY_INTERVAL_MS: '50',
  });
});
after(() => { server.closeAllConnections(); server.close(); });

test('LLM paths, with invented numbers rejected', async () => {
  const { createCommentator } = await import('../src/ai/commentary.js');
  const { isAbusive } = await import('../src/ai/moderation.js');
  const { ask } = await import('../src/ai/ask.js');
  const { summarise } = await import('../src/ai/summary.js');
  const { applyDelivery, emptyState } = await import('../src/engine/state.js');
  const { nextDelivery } = await import('../src/engine/simulator.js');

  const saved: number[] = [];
  const commentator = createCommentator(async (seq) => void saved.push(seq), () => true);
  const state = emptyState(1, 20);
  for (let seq = 1; seq <= 3; seq++) {
    const d = nextDelivery(state, 'one');
    applyDelivery(state, d, seq);
    commentator.add(seq, d);
  }
  await new Promise((r) => setTimeout(r, 400));
  commentator.stop();
  assert.deepEqual(saved, [1, 3], 'the line with an invented number is dropped');

  assert.equal(await isAbusive('a subtle insult'), true);
  assert.equal(await isAbusive('lovely cover drive'), false);
  assert.equal((await ask(state, 'which lad is tearing it up with the willow')).intent, 'top_scorer');
  const summary = await summarise(state, 1);
  assert.equal(summary.source, 'template');
  assert.doesNotMatch(summary.summary, /500/);
  assert.equal(summary.highlights.length, 3);
});
