import { useEffect, useState } from 'react';
import { api } from '../api';
import type { LeaderRow, MatchState, Prediction, Session } from '../types';

const BUCKETS = [
  { id: '0-5', title: '0 to 5', hint: 'Tight over' },
  { id: '6-10', title: '6 to 10', hint: 'Steady over' },
  { id: '11+', title: '11 or more', hint: 'Big over' },
];

export function Predict({ state, session, version, needLogin }: { state: MatchState; session: Session | null; version: number; needLogin: () => void }) {
  const [mine, setMine] = useState<Prediction[]>([]);
  const [board, setBoard] = useState<LeaderRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const next = state.nextPrediction;
  const game = state.completed ? state.game + 1 : state.game;
  const picked = mine.find((p) => p.game === game && p.innings === next.innings && p.over === next.over);

  useEffect(() => { setError(''); }, [next.over, next.innings]);
  useEffect(() => {
    api<{ leaderboard: LeaderRow[] }>('/matches/demo/leaderboard').then((d) => setBoard(d.leaderboard)).catch(() => {});
    if (session) api<{ predictions: Prediction[] }>('/matches/demo/predictions/me', { token: session.token }).then((d) => setMine(d.predictions)).catch(() => {});
    else setMine([]);
  }, [session, version]);

  async function predict(bucket: string) {
    if (!session) return needLogin();
    setBusy(true);
    setError('');
    try {
      const d = await api<{ prediction: Prediction }>('/matches/demo/predictions', { token: session.token, body: { ...next, bucket } });
      setMine((m) => [{ ...d.prediction, points: null, actualRuns: null }, ...m]);
      setBoard((await api<{ leaderboard: LeaderRow[] }>('/matches/demo/leaderboard')).leaderboard);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const me = board?.find((r) => r.userId === session?.user.id);
  return (
    <div className="predict">
      <h2>How many runs in over {next.over}?</h2>
      <p className="note">
        {next.innings !== state.innings.at(-1)?.number ? `Innings ${next.innings}. ` : ''}
        Picks lock at the first ball. Right range earns 10 points, the next range 3.
      </p>
      <div className="buckets" role="group" aria-label={`Pick a runs range for over ${next.over}`}>
        {BUCKETS.map((b) => (
          <button key={b.id} disabled={busy || !!picked} aria-pressed={picked?.bucket === b.id} onClick={() => predict(b.id)}>
            <strong>{b.title}</strong><span>{picked?.bucket === b.id ? 'Your pick' : b.hint}</span>
          </button>
        ))}
      </div>
      <p className="form-error" role="alert">{error}</p>

      {mine.length > 0 && (
        <ul className="history" aria-label="Your recent picks">
          {mine.slice(0, 4).map((p) => (
            <li key={`${p.game}-${p.innings}-${p.over}`}>
              <span>Over {p.over}, picked {p.bucket}</span>
              <strong className={p.points ? 'won' : ''}>{p.points === null ? 'Waiting' : `+${p.points} (${p.actualRuns} runs)`}</strong>
            </li>
          ))}
        </ul>
      )}

      <h2>Leaderboard</h2>
      {board === null ? <div className="skeleton" /> : board.length === 0 ? (
        <p className="empty">No picks yet. Make the first one and top the table.</p>
      ) : (
        <table className="grid board">
          <thead><tr><th scope="col">Fan</th><th scope="col">Exact</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {[...board.slice(0, 10), ...(me && me.rank > 10 ? [me] : [])].map((r) => (
              <tr key={r.userId} className={r.userId === session?.user.id ? 'me' : ''}>
                <th scope="row"><span className="rank">{r.rank}</span>{r.name}</th><td>{r.exact}</td><td><strong>{r.points}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
