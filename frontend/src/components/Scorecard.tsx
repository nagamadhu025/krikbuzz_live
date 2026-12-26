import type { Innings, MatchInfo, MatchState } from '../types';

/** Runs per over. A pink marker shows each wicket that fell in it. */
function Manhattan({ innings, overs }: { innings: Innings; overs: number }) {
  const max = Math.max(12, ...innings.overs.map((o) => o.runs));
  const w = 320 / overs;
  return (
    <figure className="manhattan">
      <svg viewBox="0 0 320 104" role="img" aria-label={`Runs per over: ${innings.overs.map((o) => `over ${o.over}, ${o.runs}`).join('; ')}`}>
        {innings.overs.map((o) => {
          const h = (o.runs / max) * 70;
          return (
            <g key={o.over}>
              <title>{`Over ${o.over}: ${o.runs} runs, ${o.wickets} wickets`}</title>
              <rect x={(o.over - 1) * w + 1.5} y={88 - h} width={w - 3} height={h} rx="2" />
              {Array.from({ length: o.wickets }, (_, n) => <circle key={n} cx={(o.over - 0.5) * w} cy={82 - h - n * 9} r="3.5" />)}
            </g>
          );
        })}
        <line x1="0" y1="88" x2="320" y2="88" />
        <text x="0" y="101">Over 1</text>
        <text x="320" y="101" textAnchor="end">Over {overs}</text>
      </svg>
      <figcaption>Runs per over, dots mark wickets</figcaption>
    </figure>
  );
}

/** Cumulative runs, over by over, so a chase can be compared with the first innings. */
function RunRace({ match, state }: { match: MatchInfo; state: MatchState }) {
  const lines = state.innings.map((i) => {
    let total = 0;
    return { number: i.number, short: match.teams.find((t) => t.id === i.battingTeam)!.short, totals: [0, ...i.overs.map((o) => (total += o.runs))] };
  });
  const max = Math.max(50, ...lines.map((l) => l.totals.at(-1)!));
  const point = (runs: number, over: number) => `${(over / state.maxOvers) * 312 + 4},${96 - (runs / max) * 88}`;
  return (
    <section>
      <h3>Run race</h3>
      <figure className="race">
        <svg viewBox="0 0 320 100" role="img" aria-label={lines.map((l) => `${l.short} ${l.totals.at(-1)} runs after ${l.totals.length - 1} overs`).join(', ')}>
          <line x1="4" y1="96" x2="316" y2="96" />
          {lines.map((l) => <polyline key={l.number} className={`n${l.number}`} points={l.totals.map(point).join(' ')} />)}
        </svg>
        <figcaption>{lines.map((l) => <span key={l.number} className={`n${l.number}`}>{l.short} {l.totals.at(-1)}</span>)}</figcaption>
      </figure>
    </section>
  );
}

export function Scorecard({ match, state }: { match: MatchInfo; state: MatchState }) {
  if (!state.innings.length) return <p className="empty">The scorecard fills in from the first ball.</p>;
  return (
    <div className="scorecards">
      <RunRace match={match} state={state} />
      {[...state.innings].reverse().map((i) => (
        <section key={i.number}>
          <h3>{match.teams.find((t) => t.id === i.battingTeam)!.name}<span>{i.runs}/{i.wickets} <small>in {i.oversText}</small></span></h3>
          <Manhattan innings={i} overs={state.maxOvers} />
          <table className="grid">
            <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead>
            <tbody>
              {i.batters.map((b) => (
                <tr key={b.name}>
                  <th scope="row">{b.name}<small>{b.out ?? 'not out'}</small></th>
                  <td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td>
                </tr>
              ))}
              <tr><th scope="row">Extras</th><td>{i.extras}</td><td colSpan={3} /></tr>
            </tbody>
          </table>
          <table className="grid">
            <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">M</th><th scope="col">R</th><th scope="col">W</th></tr></thead>
            <tbody>
              {i.bowlers.map((b) => (
                <tr key={b.name}>
                  <th scope="row">{b.name}</th>
                  <td>{Math.floor(b.balls / 6)}.{b.balls % 6}</td><td>{b.maidens}</td><td>{b.runs}</td><td><strong>{b.wickets}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
          {i.fallOfWickets.length > 0 && (
            <p className="fow">Wickets fell at {i.fallOfWickets.map((f) => `${f.score} (${f.player}, ${f.overs})`).join(', ')}.</p>
          )}
        </section>
      ))}
    </div>
  );
}
