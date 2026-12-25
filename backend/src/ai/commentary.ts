import { config } from '../config.js';
import { teamById } from '../engine/teams.js';
import type { Delivery } from '../engine/state.js';
import { complete, llmEnabled, numbersGrounded, parseJson } from './llm.js';

const choose = (seq: number, list: string[]) => list[seq % list.length];

/** Instant line built only from the ball, stored with it so no ball is ever without commentary. */
export function templateCommentary(d: Delivery, seq: number): string {
  const lead = `${d.bowler} to ${d.striker}`;
  if (d.wicket) {
    const how = { caught: `caught by ${d.wicket.fielder}`, bowled: 'bowled, the stumps are a mess', lbw: 'trapped leg before', stumped: `stumped by ${d.wicket.fielder}`, 'run out': 'run out, a direct hit' }[d.wicket.type];
    return `${lead}, OUT! ${d.wicket.player} is ${how}.`;
  }
  if (d.extraType === 'wide') return `${lead}, wide. An extra run to ${teamById(d.battingTeam).short}.`;
  if (d.extraType === 'noball') return `${lead}, no ball${d.batRuns ? `, and ${d.batRuns} off the bat` : ''}. Free hit coming up.`;
  if (d.extraType) return `${lead}, ${d.extraRuns} ${d.extraType === 'bye' ? 'bye' : 'leg bye'}${d.extraRuns > 1 ? 's' : ''}.`;
  const lines: Record<number, string[]> = {
    0: ['no run, tight line.', 'dot ball, straight to the fielder.', 'beaten outside off.', 'solid defence, no run.'],
    1: ['nudged away for a single.', 'one to deep midwicket.', 'quick single taken.'],
    2: ['two runs, good running.', 'placed into the gap, they come back for two.'],
    3: ['three runs, chased down just inside the rope.'],
    4: ['FOUR! Pierces the field.', 'FOUR! Cracked through the covers.', 'FOUR! Races to the rope.'],
    6: ['SIX! Into the stands.', 'SIX! Cleared with ease.', 'SIX! That is huge.'],
  };
  return `${lead}, ${choose(seq, lines[d.batRuns])}`;
}

type Pending = { seq: number; d: Delivery };
type Save = (seq: number, text: string) => Promise<void>;

/**
 * Upgrades template lines with LLM lines in batches, off the ball loop, so the live
 * feed never waits and free-tier rate limits survive a looping match.
 */
export function createCommentator(save: Save, hasViewers: () => boolean) {
  let queue: Pending[] = [];
  let busy = false;

  async function flush() {
    if (busy || !queue.length) return;
    busy = true;
    const batch = queue.splice(0, 8);
    try {
      const facts = batch.map(({ seq, d }) => ({
        seq, bowler: d.bowler, batter: d.striker, runsOffBat: d.batRuns, extra: d.extraType, extraRuns: d.extraRuns,
        wicket: d.wicket ? { how: d.wicket.type, out: d.wicket.player, fielder: d.wicket.fielder } : null,
      }));
      const out = await complete(
        'You are a lively cricket commentator. For each ball write ONE sentence of at most 22 words using only the facts given. ' +
        'Never mention scores, averages, history or any number not in that ball. Reply with only a JSON array of {"seq":number,"text":string}.',
        JSON.stringify(facts), { maxTokens: 1500 });
      for (const line of parseJson<{ seq: number; text: string }[]>(out) ?? []) {
        const ball = facts.find((f) => f.seq === line?.seq);
        if (!ball || typeof line.text !== 'string') continue;
        const text = line.text.trim().slice(0, 220);
        const claimsSix = /\bsix\b/i.test(text) && ball.runsOffBat !== 6;
        if (text && !claimsSix && numbersGrounded(text, JSON.stringify(ball))) await save(ball.seq, text);
      }
    } catch (e) {
      console.warn('[commentary]', (e as Error).message);
    } finally {
      busy = false;
    }
  }

  const timer = llmEnabled() ? setInterval(flush, config.llm.commentaryIntervalMs) : null;
  timer?.unref();
  return {
    add(seq: number, d: Delivery) {
      // With nobody watching, keep the template and spend no quota.
      if (!llmEnabled() || !hasViewers()) return;
      queue.push({ seq, d });
      if (queue.length > 16) queue = queue.slice(-16);
    },
    stop() { if (timer) clearInterval(timer); },
  };
}
