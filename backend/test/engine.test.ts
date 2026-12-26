import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDelivery, emptyState, isLegal } from '../src/engine/state.js';
import { nextDelivery } from '../src/engine/simulator.js';
import { pointsFor } from '../src/predictions.js';
import { answerQuery, route, REFUSAL } from '../src/ai/ask.js';
import { locallyAbusive } from '../src/ai/moderation.js';

test('30,000 simulated balls obey the laws the scoreboard depends on', () => {
  const s = emptyState(1, 20);
  let totals = new Map<string, number>();
  for (let seq = 1; seq <= 30_000; seq++) {
    const d = nextDelivery(s);
    applyDelivery(s, d, seq);
    const i = s.innings[d.innings - 1];
    const key = `${d.game}-${d.innings}`;
    totals.set(key, (totals.get(key) ?? 0) + d.batRuns + d.extraRuns);
    assert.equal(i.runs, totals.get(key), 'score is the sum of every delivery');
    assert.equal(i.batters.reduce((a, b) => a + b.runs, 0) + i.extras, i.runs);
    assert.equal(i.bowlers.reduce((a, b) => a + b.balls, 0), i.legalBalls);
    assert.equal(i.overs.reduce((a, o) => a + o.runs, 0), i.runs);
    assert.ok(i.wickets <= 10 && i.legalBalls <= 120);
    assert.ok(i.bowlers.every((b) => b.balls <= 24), 'bowling quota');
    if (i.overs.length > 1) assert.notEqual(i.overs.at(-1)!.bowler, i.overs.at(-2)!.bowler, 'no consecutive overs');
    if (!i.completed) assert.ok(i.striker !== i.nonStriker || i.striker === null);
  }
  assert.ok(s.game > 50, 'the demo loops forever');
});

test('wides and no-balls do not count towards the over', () => {
  const s = emptyState(1, 20);
  for (const [n, forced] of (['wide', 'noball', 'dot'] as const).entries()) applyDelivery(s, nextDelivery(s, forced), n + 1);
  assert.equal(s.innings[0].legalBalls, 1);
  assert.equal(isLegal(nextDelivery(s, 'wide')), false);
});

test('prediction points: exact 10, neighbour 3, otherwise 0', () => {
  assert.equal(pointsFor('0-5', 5), 10);
  assert.equal(pointsFor('0-5', 6), 3);
  assert.equal(pointsFor('6-10', 11), 3);
  assert.equal(pointsFor('0-5', 11), 0);
});

test('Ask answers from data and refuses what data cannot say', () => {
  const s = emptyState(1, 20);
  for (let seq = 1; seq <= 60; seq++) applyDelivery(s, nextDelivery(s, seq % 7 === 0 ? 'six' : 'one'), seq);
  const top = [...s.innings[0].batters].sort((a, b) => b.runs - a.runs)[0];
  const answer = (q: string) => answerQuery(s, route(q) ?? { intent: 'unanswerable' });
  assert.match(answer('Who is the top scorer?'), new RegExp(`${top.name}.*${top.runs}|joint top scorers with ${top.runs}`));
  assert.match(answer("What's the score?"), new RegExp(`${s.innings[0].runs}/`));
  for (const q of ['Who will win?', 'What is the weather like?', 'Who won the toss?', 'How many runs did Virat Kohli score?', 'What did the captain eat?']) {
    assert.equal(answer(q), REFUSAL, q);
  }
});

test('word-list moderation', () => {
  for (const bad of ['you are an idiot', 'f.u.c.k this', 'ch00tiya umpire', 'kill yourself', 'fuuuuck']) assert.ok(locallyAbusive(bad), bad);
  for (const ok of ['What a shot!', 'Scunthorpe assist', 'kill it in the death overs', 'class batting by Kabir']) assert.ok(!locallyAbusive(ok), ok);
});

test('Ask: economy and strike rate come from the scorecard', () => {
  const s = emptyState(1, 20);
  for (let seq = 1; seq <= 24; seq++) applyDelivery(s, nextDelivery(s, seq % 2 ? 'four' : 'one'), seq);
  for (const q of ['Who has the best economy?', 'Who has the best strike rate?']) {
    const answer = answerQuery(s, route(q)!);
    assert.match(answer, /has the best/);
  }
});
