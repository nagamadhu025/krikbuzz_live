import { useEffect, useState } from 'react';
import type { Ball, MatchInfo, MatchState } from '../types';

export const chipClass = (label: string) =>
  label === 'W' ? 'wicket' : label === '6' ? 'six' : label === '4' ? 'four' : /wd|nb/.test(label) ? 'extra' : label === '0' ? 'dot' : 'run';
const chipText = (label: string) => (label === '0' ? '•' : label);

export function Chip({ label }: { label: string }) {
  return <span className={`chip ${chipClass(label)}`}>{chipText(label)}</span>;
}

/** A moment of theatre, only for the balls that change a match. */
function Moment({ ball }: { ball: Ball | null }) {
  const [shown, setShown] = useState<Ball | null>(null);
  useEffect(() => {
    if (!ball || !(ball.wicket || ball.batRuns === 4 || ball.batRuns === 6)) return;
    setShown(ball);
    const t = window.setTimeout(() => setShown(null), 1500);
    return () => window.clearTimeout(t);
  }, [ball]);
  if (!shown) return null;
  const kind = shown.wicket ? 'wicket' : shown.batRuns === 6 ? 'six' : 'four';
  return (
    <div className={`moment ${kind}`} key={shown.seq} aria-hidden="true">
      <strong>{kind === 'wicket' ? 'Out!' : kind === 'six' ? 'Six!' : 'Four!'}</strong>
      <span>{shown.wicket ? shown.wicket.player : shown.batter}</span>
    </div>
  );
}

export function Scoreboard({ match, state, latest, compact }: { match: MatchInfo; state: MatchState; latest: Ball | null; compact: boolean }) {
  const i = state.innings.at(-1);
  const team = (id: string) => match.teams.find((t) => t.id === id)!;
  if (!i) return <section className="hero"><p>The first ball is moments away.</p></section>;
  const other = state.innings.length > 1 ? state.innings[0] : null;
  const rows = [i.striker, i.nonStriker].map((name) => i.batters.find((b) => b.name === name)).filter(Boolean) as typeof i.batters;
  const bowler = i.bowlers.find((b) => b.name === i.bowler);
  const over = i.overs.at(-1);
  const extraBalls = i.thisOver.filter((l) => /wd|nb/.test(l)).length;

  return (
    <section className={compact ? 'hero compact' : 'hero'} aria-label="Live scoreboard">
      <Moment ball={latest} />
      <p className="fixture">
        <b className={`badge ${i.battingTeam}`}>{team(i.battingTeam).short}</b>
        {team(i.battingTeam).name} <span>batting against {team(i.bowlingTeam).name}</span>
      </p>
      <div className="scoreline">
        <p className="score" aria-label={`${i.runs} runs for ${i.wickets} wickets`}>
          <span key={i.runs} className="roll">{i.runs}</span>
          <span className="slash">/</span>
          <span key={`w${i.wickets}`} className="roll">{i.wickets}</span>
        </p>
        <dl className="figures">
          <div><dt>Overs</dt><dd>{i.oversText}<small> of {state.maxOvers}</small></dd></div>
          <div><dt>Run rate</dt><dd>{i.runRate.toFixed(2)}</dd></div>
          {state.chase && !state.completed && <div><dt>Required rate</dt><dd>{state.chase.requiredRate.toFixed(2)}</dd></div>}
        </dl>
      </div>
      <p className="situation">
        {state.result
          ? state.result
          : state.chase
            ? `${team(i.battingTeam).short} need ${state.chase.runsNeeded} from ${state.chase.ballsLeft} balls. ${team(other!.battingTeam).short} made ${other!.runs}/${other!.wickets}.`
            : `First innings. Partnership ${i.partnership.runs} from ${i.partnership.balls}.`}
        {i.freeHit && !i.completed && <span className="freehit">Free hit</span>}
      </p>

      <div className="players">
        <table>
          <thead><tr><th scope="col">Batting</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.name}>
                <th scope="row">{b.name}{b.name === i.striker && <span className="onstrike" title="On strike"><span className="sr-only">on strike</span></span>}</th>
                <td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {bowler && <p className="bowling"><span>{bowler.name}</span> {bowler.wickets}/{bowler.runs} in {Math.floor(bowler.balls / 6)}.{bowler.balls % 6}</p>}
      </div>

      <div className="over">
        <h2>Over {over?.over}<small>{over?.runs} runs</small></h2>
        <ol aria-label="Balls in this over">
          {i.thisOver.map((label, n) => <li key={`${over?.over}-${n}`}><Chip label={label} /></li>)}
          {Array.from({ length: Math.max(0, 6 + extraBalls - i.thisOver.length) }, (_, n) => (
            <li key={`empty-${n}`} aria-hidden="true"><span className="chip pending" /></li>
          ))}
        </ol>
      </div>
    </section>
  );
}
