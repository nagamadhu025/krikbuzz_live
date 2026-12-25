import type { Ball, MatchInfo, Summary } from '../types';
import { Chip } from './Scoreboard';

export function Feed({ balls, summaries, match }: { balls: Ball[]; summaries: Summary[]; match: MatchInfo }) {
  const short = (id: string) => match.teams.find((t) => t.id === id)!.short;
  if (!balls.length) return <p className="empty">No balls yet. Commentary appears here the moment play starts.</p>;
  return (
    <>
      {summaries[0] && (
        <article className="summary">
          <h3>{short(summaries[0].team)} innings in review</h3>
          <p>{summaries[0].summary}</p>
          <ul>{summaries[0].highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </article>
      )}
      <ol className="feed" aria-label="Ball by ball, newest first">
        {balls.map((b) => (
          <li key={b.seq} className={b.wicket ? 'is-wicket' : b.batRuns >= 4 ? 'is-boundary' : ''}>
            <div className="mark">
              <Chip label={b.label} />
              <span className="ball-no">{b.over - 1}.{b.ball}</span>
            </div>
            <div>
              <p>{b.commentary}</p>
              <p className="after">
                {short(b.battingTeam)} {b.score.runs}/{b.score.wickets}
                {b.commentarySource === 'ai' && <span className="ai">AI commentary</span>}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
