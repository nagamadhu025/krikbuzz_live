import type { Db } from './db.js';
import type { MatchState } from './engine/state.js';

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];
export const bucketFor = (runs: number): Bucket => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

/** 10 for the right bucket, 3 for a neighbouring one. */
export function pointsFor(guess: Bucket, runs: number): number {
  const gap = Math.abs(BUCKETS.indexOf(guess) - BUCKETS.indexOf(bucketFor(runs)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}

/** Scores every finished over that still has open predictions. Safe to repeat. */
export async function scoreFinishedOvers(db: Db, matchId: string, s: MatchState): Promise<boolean> {
  const open = await db.query<{ innings: number; over_no: number }>(
    `SELECT DISTINCT innings, over_no FROM predictions WHERE match_id = $1 AND game = $2 AND points IS NULL`, [matchId, s.game]);
  let changed = false;
  for (const { innings, over_no } of open) {
    const i = s.innings[innings - 1];
    if (!i) continue;
    const at = i.overs.findIndex((o) => o.over === over_no);
    const over = i.overs[at];
    if (!over) {
      // The innings ended before this over was bowled: void it.
      if (i.completed) await db.query(`DELETE FROM predictions WHERE match_id = $1 AND game = $2 AND innings = $3 AND over_no = $4 AND points IS NULL`, [matchId, s.game, innings, over_no]);
      continue;
    }
    const finished = i.completed || at < i.overs.length - 1 || i.legalBalls >= over_no * 6;
    if (!finished) continue;
    for (const bucket of BUCKETS) {
      await db.query(
        `UPDATE predictions SET points = $1, actual_runs = $2 WHERE match_id = $3 AND game = $4 AND innings = $5 AND over_no = $6 AND bucket = $7 AND points IS NULL`,
        [pointsFor(bucket, over.runs), over.runs, matchId, s.game, innings, over_no, bucket]);
    }
    changed = true;
  }
  return changed;
}

export function leaderboard(db: Db, matchId: string) {
  return db.query<{ userId: number; name: string; points: number; exact: number; predictions: number }>(
    `SELECT u.id AS "userId", u.name, COALESCE(SUM(p.points), 0)::int AS points,
            COUNT(*) FILTER (WHERE p.points = 10)::int AS exact, COUNT(*)::int AS predictions
       FROM predictions p JOIN users u ON u.id = p.user_id
      WHERE p.match_id = $1
      GROUP BY u.id, u.name
      ORDER BY points DESC, exact DESC, u.id
      LIMIT 100`, [matchId]);
}
