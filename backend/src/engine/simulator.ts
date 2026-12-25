import { BOWLERS_FROM, teamById } from './teams.js';
import { battingTeamFor, bowlersOf, otherTeam, type Delivery, type ExtraType, type MatchState, type WicketType } from './state.js';

export type Forced = 'dot' | 'one' | 'two' | 'four' | 'six' | 'wicket' | 'wide' | 'noball';

const pick = <T>(list: T[], rnd: () => number) => list[Math.floor(rnd() * list.length)];
function weighted<T>(table: [T, number][], rnd: () => number): T {
  let r = rnd() * table.reduce((a, [, w]) => a + w, 0);
  for (const [v, w] of table) if ((r -= w) <= 0) return v;
  return table[0][0];
}

/** Choose the next delivery that is legal cricket given the current state. */
export function nextDelivery(s: MatchState, forced?: Forced, rnd: () => number = Math.random): Delivery {
  const fresh = s.completed || s.innings.length === 0;
  const game = s.completed ? s.game + 1 : s.game;
  const last = fresh ? undefined : s.innings.at(-1)!;
  const inningsNo: 1 | 2 = !last ? 1 : last.completed ? 2 : last.number;
  const i = last && !last.completed ? last : undefined;
  const battingTeam = i?.battingTeam ?? battingTeamFor(game, inningsNo);
  const order = teamById(battingTeam).players;
  const bowlingTeam = otherTeam(battingTeam);

  const used = new Set(i?.batters.map((b) => b.name) ?? []);
  const nextIn = () => { const n = order.find((p) => !used.has(p))!; used.add(n); return n; };
  const striker = i ? i.striker ?? nextIn() : nextIn();
  const nonStriker = i ? i.nonStriker ?? nextIn() : nextIn();

  const legalBalls = i?.legalBalls ?? 0;
  const startingOver = legalBalls % 6 === 0 && (i?.overs.at(-1)?.over ?? 0) !== legalBalls / 6 + 1;
  let bowler = i?.bowler ?? '';
  if (!i || startingOver) {
    const squad = bowlersOf(bowlingTeam);
    const quota = Math.ceil(s.maxOvers / squad.length);
    const bowled = (n: string) => i?.overs.filter((o) => o.bowler === n).length ?? 0;
    const eligible = squad.filter((n) => n !== i?.previousBowler && bowled(n) < quota);
    const pool = eligible.length ? eligible : squad.filter((n) => n !== i?.previousBowler);
    const fewest = Math.min(...pool.map(bowled));
    bowler = pick(pool.filter((n) => bowled(n) === fewest), rnd);
  }

  // Later overs and tail-enders swing harder and get out more often.
  const death = legalBalls >= s.maxOvers * 6 * 0.75 ? 1.6 : 1;
  const tail = order.indexOf(striker) >= BOWLERS_FROM ? 1.7 : 1;
  const outcome: Forced | 'three' | 'bye' | 'legbye' = forced ?? weighted<Forced | 'three' | 'bye' | 'legbye'>([
    ['dot', 31], ['one', 34], ['two', 8], ['three', 1], ['four', 11 * death], ['six', 5 * death],
    ['wicket', 4.2 * tail * (death > 1 ? 1.3 : 1)], ['wide', 3.5], ['noball', 0.8], ['bye', 0.6], ['legbye', 1.4],
  ], rnd);

  let batRuns = 0;
  let extraType: ExtraType | null = null;
  let extraRuns = 0;
  let wicket: Delivery['wicket'] = null;
  switch (outcome) {
    case 'one': batRuns = 1; break;
    case 'two': batRuns = 2; break;
    case 'three': batRuns = 3; break;
    case 'four': batRuns = 4; break;
    case 'six': batRuns = 6; break;
    case 'wide': extraType = 'wide'; extraRuns = 1; break;
    case 'noball': extraType = 'noball'; extraRuns = 1; batRuns = pick([0, 0, 1, 4, 6], rnd); break;
    case 'bye': case 'legbye': extraType = outcome; extraRuns = pick([1, 1, 1, 2, 4], rnd); break;
    case 'wicket': {
      const type: WicketType = i?.freeHit ? 'run out'
        : weighted<WicketType>([['caught', 55], ['bowled', 20], ['lbw', 12], ['run out', 8], ['stumped', 5]], rnd);
      const fielders = teamById(bowlingTeam).players.filter((p) => p !== bowler);
      wicket = { type, player: striker };
      if (type === 'caught') wicket.fielder = pick(fielders, rnd);
      if (type === 'stumped') wicket.fielder = teamById(bowlingTeam).players[3];
    }
  }

  return {
    game, innings: inningsNo, over: Math.floor(legalBalls / 6) + 1, ball: (legalBalls % 6) + 1,
    battingTeam, striker, nonStriker, bowler, batRuns, extraType, extraRuns, wicket,
  };
}
