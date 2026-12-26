import type { Db } from './db.js';
import type { Bus } from './bus.js';
import type { Push } from './push.js';
import { config } from './config.js';
import { TEAMS, teamById } from './engine/teams.js';
import { applyDelivery, ballLabel, emptyState, isLegal, oversText, runRate, stateView, type Delivery, type MatchState } from './engine/state.js';
import { nextDelivery, type Forced } from './engine/simulator.js';
import { createCommentator, templateCommentary } from './ai/commentary.js';
import { summarise } from './ai/summary.js';
import { scoreFinishedOvers } from './predictions.js';

export const MATCH_ID = 'demo';

interface Row { seq: number; data: string; commentary: string; commentary_source: string }

export function toBall(row: Row) {
  const { delivery: d, score, at } = JSON.parse(row.data) as { delivery: Delivery; score: object; at: string };
  return {
    type: 'ball' as const, matchId: MATCH_ID, seq: row.seq, game: d.game, innings: d.innings, over: d.over, ball: d.ball,
    legal: isLegal(d), label: ballLabel(d), battingTeam: d.battingTeam, batter: d.striker, nonStriker: d.nonStriker, bowler: d.bowler,
    runs: d.batRuns + d.extraRuns, batRuns: d.batRuns, extras: d.extraRuns, extraType: d.extraType, wicket: d.wicket,
    score, commentary: row.commentary, commentarySource: row.commentary_source, at,
  };
}

export async function ballsSince(db: Db, since: number, limit?: number) {
  const rows = await db.query<Row>(
    `SELECT seq, data, commentary, commentary_source FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq${limit ? ` LIMIT ${Math.trunc(limit)}` : ''}`, [MATCH_ID, since]);
  return rows.map(toBall);
}

export async function createMatchService(db: Db, bus: Bus, push: Push, hasViewers: () => boolean) {
  const state: MatchState = emptyState(1, config.matchOvers);
  let chain: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };

  /** Catch the in-memory scorecard up with storage (another instance may have bowled). */
  async function syncNow() {
    const since = state.seq;
    const rows = since
      ? await db.query<Row>(`SELECT seq, data FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq`, [MATCH_ID, since])
      : await db.query<Row>(`SELECT seq, data FROM balls WHERE match_id = $1 AND game = (SELECT MAX(game) FROM balls WHERE match_id = $1) ORDER BY seq`, [MATCH_ID]);
    for (const row of rows) applyDelivery(state, JSON.parse(row.data).delivery, row.seq);
  }

  const commentator = createCommentator(async (seq, text) => {
    await db.query(`UPDATE balls SET commentary = $1, commentary_source = 'ai' WHERE match_id = $2 AND seq = $3`, [text, MATCH_ID, seq]);
    await bus.publish({ type: 'commentary', matchId: MATCH_ID, seq, text });
  }, hasViewers);

  async function afterBall(snapshot: MatchState, d: Delivery) {
    const i = snapshot.innings[d.innings - 1];
    if ((isLegal(d) && i.legalBalls % 6 === 0) || i.completed) {
      if (await scoreFinishedOvers(db, MATCH_ID, snapshot)) await bus.publish({ type: 'leaderboard', matchId: MATCH_ID });
    }
    if (d.wicket) {
      void push.notify(`Wicket! ${d.wicket.player} is out`, `${teamById(d.battingTeam).short} ${i.runs}/${i.wickets} after ${oversText(i.legalBalls)} overs`)
        .catch((e) => console.warn('[push]', e.message));
    }
    if (i.completed) {
      // Fire and forget: the LLM must never hold up the next ball.
      void summarise(snapshot, d.innings).then(async (summary) => {
        await db.query(`INSERT INTO summaries (match_id, game, innings, data) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          [MATCH_ID, summary.game, summary.innings, JSON.stringify(summary)]);
        await bus.publish({ type: 'summary', matchId: MATCH_ID, summary });
      }).catch((e) => console.warn('[summary]', e.message));
    }
  }

  function produce(forced?: Forced) {
    return exclusive(async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        await syncNow();
        const d = nextDelivery(state, forced);
        const seq = state.seq + 1;
        const next = applyDelivery(structuredClone(state), d, seq);
        const i = next.innings[d.innings - 1];
        const score = {
          runs: i.runs, wickets: i.wickets, overs: oversText(i.legalBalls), runRate: runRate(i.runs, i.legalBalls),
          target: d.innings === 2 ? next.innings[0].runs + 1 : null,
        };
        const data = JSON.stringify({ delivery: d, score, at: new Date().toISOString() });
        const commentary = templateCommentary(d, seq);
        const inserted = await db.query(
          `INSERT INTO balls (match_id, seq, game, innings, over_no, data, commentary) VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (match_id, seq) DO NOTHING RETURNING seq`,
          [MATCH_ID, seq, d.game, d.innings, d.over, data, commentary]);
        if (!inserted.length) continue; // another instance took this seq
        Object.assign(state, next);
        const ball = toBall({ seq, data, commentary, commentary_source: 'template' });
        await bus.publish(ball);
        await bus.publish({ type: 'state', matchId: MATCH_ID, state: stateView(state) });
        commentator.add(seq, d);
        await afterBall(structuredClone(state), d);
        return ball;
      }
      throw new Error('Could not bowl a ball: sequence contention');
    });
  }

  await syncNow();
  await scoreFinishedOvers(db, MATCH_ID, state);

  return {
    produce,
    /** Fresh state, safe to read after awaiting. */
    current: () => exclusive(async () => { await syncNow(); return structuredClone(state); }),
    info(s: MatchState) {
      return {
        id: MATCH_ID, title: `${TEAMS[0].name} vs ${TEAMS[1].name}`, status: 'live', teams: TEAMS,
        overs: config.matchOvers, game: s.game, seq: s.seq,
      };
    },
    stop: async () => { commentator.stop(); await chain; },
  };
}
export type MatchService = Awaited<ReturnType<typeof createMatchService>>;
