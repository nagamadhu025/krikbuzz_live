import { useEffect, useState } from 'react';
import { api } from '../api';
import type { MatchInfo, MatchState, Session } from '../types';

export const REACTIONS = [
  { id: 'fire', emoji: '🔥', label: 'On fire' },
  { id: 'clap', emoji: '👏', label: 'Applause' },
  { id: 'wow', emoji: '😮', label: 'Wow' },
  { id: 'heartbreak', emoji: '💔', label: 'Heartbreak' },
];
export interface Burst { key: number; reaction: string }

/** The crowd: tap to react, and everyone watching sees it rise. */
export function Reactions({ bursts, session, needLogin }: { bursts: Burst[]; session: Session | null; needLogin: () => void }) {
  const [error, setError] = useState('');
  async function react(reaction: string) {
    if (!session) return needLogin();
    setError('');
    navigator.vibrate?.(15);
    try { await api('/matches/demo/react', { token: session.token, body: { reaction } }); }
    catch (e) { setError((e as Error).message); }
  }
  return (
    <div className="reactions" role="group" aria-label="React with the crowd">
      <div className="floaters" aria-hidden="true">
        {bursts.map((b) => <span key={b.key} style={{ left: `${(b.key * 37) % 88}%` }}>{REACTIONS.find((r) => r.id === b.reaction)?.emoji}</span>)}
      </div>
      {REACTIONS.map((r) => <button key={r.id} onClick={() => react(r.id)} aria-label={r.label}>{r.emoji}</button>)}
      <p className="form-error" role="alert">{error}</p>
    </div>
  );
}

const OUTCOMES = [['dot', 'Dot'], ['one', '1'], ['four', 'Four'], ['six', 'Six'], ['wicket', 'Wicket'], ['wide', 'Wide'], ['noball', 'No ball']];

/** Admin only. The server enforces the role; this just hides the buttons from fans. */
export function AdminPanel({ session }: { session: Session }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function bowl(outcome: string) {
    setBusy(true);
    setNote('');
    try { await api('/matches/demo/simulate', { token: session.token, body: { outcome } }); }
    catch (e) { setNote((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <details className="admin">
      <summary>Match controls</summary>
      <div>{OUTCOMES.map(([id, label]) => <button key={id} disabled={busy} onClick={() => bowl(id)}>{label}</button>)}</div>
      <p className="form-error" role="alert">{note}</p>
    </details>
  );
}

/** A slim score that stays on screen once the big scoreboard scrolls away. */
export function MiniScore({ match, state }: { match: MatchInfo; state: MatchState }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const hero = document.querySelector('.hero');
      setShow(!!hero && hero.getBoundingClientRect().bottom < 8);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const i = state.innings.at(-1);
  if (!show || !i) return null;
  return (
    <button className="mini" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
      <strong>{match.teams.find((t) => t.id === i.battingTeam)!.short} {i.runs}/{i.wickets}</strong>
      <span>{i.oversText} overs</span>
      <span>{state.chase ? `Need ${state.chase.runsNeeded} from ${state.chase.ballsLeft}` : `Run rate ${i.runRate.toFixed(2)}`}</span>
    </button>
  );
}

/** Install as an app (when the browser offers it) and share the live score. */
export function AppActions({ match, state }: { match: MatchInfo; state: MatchState }) {
  const [install, setInstall] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const offer = (e: Event) => { e.preventDefault(); setInstall(e); };
    window.addEventListener('beforeinstallprompt', offer);
    return () => window.removeEventListener('beforeinstallprompt', offer);
  }, []);
  async function share() {
    const i = state.innings.at(-1);
    const score = i ? `${match.teams.find((t) => t.id === i.battingTeam)!.short} ${i.runs}/${i.wickets} in ${i.oversText}. ` : '';
    const url = window.location.origin;
    try {
      if (navigator.share) await navigator.share({ title: 'Krikbuzz Live', text: `${score}Watch with me.`, url });
      else {
        await navigator.clipboard.writeText(`${score}${url}`);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch { /* the fan closed the share sheet */ }
  }
  return (
    <div className="actions">
      <button onClick={share}>{copied ? 'Link copied' : 'Share score'}</button>
      {install && <button onClick={() => { install.prompt(); setInstall(null); }}>Install app</button>}
    </div>
  );
}
