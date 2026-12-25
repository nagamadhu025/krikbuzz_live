import { TEAMS, BOWLERS_FROM, teamById } from './teams.js';

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'run out';

/** What happened on one delivery. Everything else is derived from a list of these. */
export interface Delivery {
  game: number;
  innings: 1 | 2;
  over: number; // 1-based over number
  ball: number; // legal-ball position in the over, 1-6 (an illegal ball repeats the number)
  battingTeam: string;
  striker: string;
  nonStriker: string;
  bowler: string;
  batRuns: number;
  extraType: ExtraType | null;
  extraRuns: number;
  wicket: { type: WicketType; player: string; fielder?: string } | null;
}

export interface Batter { name: string; runs: number; balls: number; fours: number; sixes: number; out: string | null }
export interface Bowler { name: string; balls: number; runs: number; wickets: number; maidens: number; wides: number; noballs: number }

export interface Innings {
  number: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  batters: Batter[];
  bowlers: Bowler[];
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  previousBowler: string | null;
  overs: { over: number; runs: number; wickets: number; bowler: string }[];
  thisOver: string[];
  fallOfWickets: { player: string; score: number; wicket: number; overs: string }[];
  partnership: { runs: number; balls: number };
  freeHit: boolean;
  completed: boolean;
}

export interface MatchState {
  game: number;
  seq: number;
  maxOvers: number;
  innings: Innings[];
  completed: boolean;
  result: string | null;
}

export const oversText = (legalBalls: number) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
export const runRate = (runs: number, legalBalls: number) =>
  legalBalls ? Math.round((runs * 600) / legalBalls) / 100 : 0;
export const isLegal = (d: Delivery) => d.extraType !== 'wide' && d.extraType !== 'noball';

export function emptyState(game: number, maxOvers: number, seq = 0): MatchState {
  return { game, seq, maxOvers, innings: [], completed: false, result: null };
}

/** Which side bats first alternates from game to game. */
export function battingTeamFor(game: number, innings: 1 | 2): string {
  return TEAMS[(game - 1 + innings - 1) % 2].id;
}
export const otherTeam = (id: string) => TEAMS.find((t) => t.id !== id)!.id;
export const bowlersOf = (teamId: string) => teamById(teamId).players.slice(BOWLERS_FROM);

function newInnings(d: Delivery): Innings {
  return {
    number: d.innings, battingTeam: d.battingTeam, bowlingTeam: otherTeam(d.battingTeam),
    runs: 0, wickets: 0, legalBalls: 0, extras: 0, batters: [], bowlers: [],
    striker: null, nonStriker: null, bowler: null, previousBowler: null, overs: [], thisOver: [],
    fallOfWickets: [], partnership: { runs: 0, balls: 0 }, freeHit: false, completed: false,
  };
}

function batter(i: Innings, name: string): Batter {
  let b = i.batters.find((x) => x.name === name);
  if (!b) i.batters.push((b = { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null }));
  return b;
}

export function ballLabel(d: Delivery): string {
  if (d.wicket) return 'W';
  if (d.extraType === 'wide') return d.extraRuns > 1 ? `${d.extraRuns}wd` : 'wd';
  if (d.extraType === 'noball') return d.batRuns ? `nb+${d.batRuns}` : 'nb';
  if (d.extraType === 'bye') return `${d.extraRuns}b`;
  if (d.extraType === 'legbye') return `${d.extraRuns}lb`;
  return String(d.batRuns);
}

/** The single reducer behind the scoreboard, the simulator and "Ask the match". Mutates state. */
export function applyDelivery(s: MatchState, d: Delivery, seq: number): MatchState {
  if (d.game !== s.game) Object.assign(s, emptyState(d.game, s.maxOvers));
  s.seq = seq;
  let i = s.innings[d.innings - 1];
  if (!i) s.innings[d.innings - 1] = i = newInnings(d);

  if (i.legalBalls % 6 === 0 && (i.overs.at(-1)?.over ?? 0) !== d.over) {
    i.overs.push({ over: d.over, runs: 0, wickets: 0, bowler: d.bowler });
    i.thisOver = [];
  }
  const over = i.overs.at(-1)!;
  const legal = isLegal(d);
  const total = d.batRuns + d.extraRuns;
  const offBowler = d.extraType === 'bye' || d.extraType === 'legbye' ? 0 : total;

  i.bowler = d.bowler;
  let bw = i.bowlers.find((x) => x.name === d.bowler);
  if (!bw) i.bowlers.push((bw = { name: d.bowler, balls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noballs: 0 }));
  const st = batter(i, d.striker);
  batter(i, d.nonStriker);

  i.runs += total;
  i.extras += d.extraRuns;
  over.runs += total;
  bw.runs += offBowler;
  if (d.extraType === 'wide') bw.wides++;
  if (d.extraType === 'noball') bw.noballs++;
  if (d.extraType !== 'wide') st.balls++;
  st.runs += d.batRuns;
  if (d.batRuns === 4) st.fours++;
  if (d.batRuns === 6) st.sixes++;
  i.partnership.runs += total;
  if (legal) { i.legalBalls++; bw.balls++; i.partnership.balls++; }
  i.thisOver.push(ballLabel(d));

  let striker: string | null = d.striker;
  let nonStriker: string | null = d.nonStriker;
  // Runs physically run decide the strike: the automatic wide/no-ball run doesn't count.
  const ran = d.extraType === 'wide' ? d.extraRuns - 1 : d.extraType === 'noball' ? d.batRuns : total;
  if (ran % 2 === 1 && d.batRuns !== 6) [striker, nonStriker] = [nonStriker, striker];

  if (d.wicket) {
    i.wickets++;
    over.wickets++;
    const out = batter(i, d.wicket.player);
    out.out = d.wicket.type === 'run out' ? 'run out'
      : d.wicket.type === 'caught' ? `c ${d.wicket.fielder} b ${d.bowler}`
      : d.wicket.type === 'stumped' ? `st ${d.wicket.fielder} b ${d.bowler}`
      : `${d.wicket.type === 'lbw' ? 'lbw ' : ''}b ${d.bowler}`;
    if (d.wicket.type !== 'run out') bw.wickets++;
    i.fallOfWickets.push({ player: d.wicket.player, score: i.runs, wicket: i.wickets, overs: oversText(i.legalBalls) });
    i.partnership = { runs: 0, balls: 0 };
    if (striker === d.wicket.player) striker = null;
    if (nonStriker === d.wicket.player) nonStriker = null;
  }
  i.freeHit = d.extraType === 'noball' || (i.freeHit && !legal);

  if (legal && i.legalBalls % 6 === 0) {
    [striker, nonStriker] = [nonStriker, striker];
    i.previousBowler = d.bowler;
    // A maiden concedes nothing chargeable to the bowler across six legal balls.
    if (i.thisOver.every((l) => ['0', 'W'].includes(l) || /l?b$/.test(l) && !l.startsWith('n'))) bw.maidens++;
  }
  i.striker = striker;
  i.nonStriker = nonStriker;

  const target = d.innings === 2 ? s.innings[0].runs + 1 : null;
  if (i.wickets >= 10 || i.legalBalls >= s.maxOvers * 6 || (target !== null && i.runs >= target)) {
    i.completed = true;
    if (d.innings === 2) {
      s.completed = true;
      const first = s.innings[0];
      const chasing = teamById(i.battingTeam).name;
      const defending = teamById(first.battingTeam).name;
      const margin = first.runs - i.runs;
      s.result = i.runs > first.runs
        ? `${chasing} won by ${10 - i.wickets} wicket${10 - i.wickets === 1 ? '' : 's'}`
        : margin === 0 ? 'Match tied' : `${defending} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  }
  return s;
}

/** Scoreboard-level view sent to clients. */
export function stateView(s: MatchState) {
  const innings = s.innings.map((i) => ({
    ...i,
    overs: i.overs,
    oversText: oversText(i.legalBalls),
    runRate: runRate(i.runs, i.legalBalls),
  }));
  const current = innings.at(-1) ?? null;
  let chase = null;
  if (current?.number === 2) {
    const target = innings[0].runs + 1;
    const ballsLeft = s.maxOvers * 6 - current.legalBalls;
    const runsNeeded = Math.max(0, target - current.runs);
    chase = { target, runsNeeded, ballsLeft, requiredRate: ballsLeft ? Math.round((runsNeeded * 600) / ballsLeft) / 100 : 0 };
  }
  return { game: s.game, seq: s.seq, maxOvers: s.maxOvers, innings, chase, completed: s.completed, result: s.result, nextPrediction: nextPredictionSlot(s) };
}

/** The next over that hasn't started yet. */
export function nextPredictionSlot(s: MatchState): { innings: 1 | 2; over: number } {
  const i = s.innings.at(-1);
  if (!i || s.completed) return { innings: 1, over: 1 };
  const lastStarted = i.overs.at(-1)!.over;
  if (i.completed || lastStarted >= s.maxOvers) return i.number === 1 ? { innings: 2, over: 1 } : { innings: 1, over: 1 };
  return { innings: i.number, over: lastStarted + 1 };
}
