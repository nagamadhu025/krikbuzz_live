import { KeyboardEvent, useState } from 'react';
import { useMatch } from './useMatch';
import { store } from './api';
import { enableWicketAlerts, pushSupported } from './push';
import type { Session } from './types';
import { Scoreboard } from './components/Scoreboard';
import { Feed } from './components/Feed';
import { Scorecard } from './components/Scorecard';
import { Predict } from './components/Predict';
import { Chat } from './components/Chat';
import { Ask } from './components/Ask';
import { AuthDialog } from './components/AuthDialog';
import { Icon } from './components/Icon';
import { AdminPanel, AppActions, MiniScore, Reactions } from './components/Extras';

const TABS = [
  { id: 'live', label: 'Live' }, { id: 'card', label: 'Scorecard' }, { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' }, { id: 'ask', label: 'Ask' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default function App() {
  const m = useMatch();
  const [tab, setTab] = useState<Tab>('live');
  // On wide screens the outer columns each hold two panels.
  const [left, setLeft] = useState<'live' | 'card'>('live');
  const [right, setRight] = useState<'chat' | 'ask'>('chat');
  const [session, setSession] = useState<Session | null>(() => store.get<Session>('kb:session'));
  const [authOpen, setAuthOpen] = useState(false);
  const [toast, setToast] = useState('');

  const saveSession = (s: Session | null) => { setSession(s); store.set('kb:session', s); };
  const needLogin = () => setAuthOpen(true);
  const choose = (t: Tab) => {
    setTab(t);
    if (t === 'live' || t === 'card') setLeft(t);
    if (t === 'chat' || t === 'ask') setRight(t);
    window.scrollTo({ top: 0 });
  };
  function arrows(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length].id;
    choose(next);
    document.getElementById(`tab-${next}`)?.focus();
  }
  async function alerts() {
    if (!session) return needLogin();
    try { setToast(await enableWicketAlerts(session.token)); }
    catch (e) { setToast((e as Error).message); }
    window.setTimeout(() => setToast(''), 5000);
  }

  const panel = (id: Tab, wide: boolean) => ({
    id: `panel-${id}`, className: `panel ${tab === id ? 'on' : ''} ${wide ? 'wide-on' : ''}`, 'aria-labelledby': `tab-${id}`, role: 'tabpanel',
  });
  const switcher = <T extends Tab>(options: [T, string][], value: T, set: (v: T) => void) => (
    <div className="switcher">
      {options.map(([id, label]) => <button key={id} aria-pressed={value === id} onClick={() => { set(id); setTab(id); }}>{label}</button>)}
    </div>
  );
  const last = m.latest;
  const announce = last && (last.wicket || last.batRuns >= 4)
    ? `${last.wicket ? `${last.wicket.player} is out` : `${last.batRuns} runs by ${last.batter}`}. ${last.score.runs} for ${last.score.wickets}.` : '';

  return (
    <>
      <a className="skip" href="#content">Skip to match centre</a>
      <header className="top">
        <h1>Krikbuzz<span>Live</span></h1>
        <p className={`status ${m.status}`} role="status">
          {m.status === 'live' ? (m.watching > 1 ? `${m.watching} watching` : 'Live') : m.status === 'offline' ? 'Offline' : m.status === 'connecting' ? 'Connecting' : 'Reconnecting'}
        </p>
        {pushSupported && <button className="ghost" onClick={alerts}><Icon name="bell" /><span className="sr-only">Turn on wicket alerts</span></button>}
        {session
          ? <button className="ghost" onClick={() => saveSession(null)}>Log out</button>
          : <button className="solid" onClick={needLogin}>Join in</button>}
      </header>

      {m.status === 'offline' && <p className="banner">You're offline. This is the last scorecard saved on your phone.</p>}
      {m.caughtUp > 0 && <p className="banner good" role="status">Caught up on {m.caughtUp} ball{m.caughtUp === 1 ? '' : 's'} you missed.</p>}
      {toast && <p className="toast" role="status">{toast}</p>}
      <p className="sr-only" aria-live="polite">{announce}</p>

      <main id="content">
        {!m.match || !m.state ? (
          <div className="loading">
            {m.error
              ? <><h2>The match didn't load</h2><p>{m.error}</p><button className="primary" onClick={m.retryNow}>Try again</button></>
              : <><div className="skeleton tall" /><div className="skeleton" /><div className="skeleton" /><span className="sr-only">Loading the match</span></>}
          </div>
        ) : (
          <>
            <MiniScore match={m.match} state={m.state} />
            <Scoreboard match={m.match} state={m.state} latest={m.latest} compact={tab !== 'live'} />
            <Reactions bursts={m.bursts} session={session} needLogin={needLogin} />
            {session?.user.role === 'admin' && <AdminPanel session={session} />}
            <div className="columns">
              <div className="column">
                {switcher([['live', 'Ball by ball'], ['card', 'Scorecard']], left, setLeft)}
                <section {...panel('live', left === 'live')}><Feed balls={m.balls} summaries={m.summaries} match={m.match} /></section>
                <section {...panel('card', left === 'card')}><Scorecard match={m.match} state={m.state} /></section>
              </div>
              <div className="column">
                <section {...panel('predict', true)}><Predict state={m.state} session={session} version={m.scoreVersion} needLogin={needLogin} /></section>
              </div>
              <div className="column">
                {switcher([['chat', 'Fan chat'], ['ask', 'Ask the match']], right, setRight)}
                <section {...panel('chat', right === 'chat')}><Chat messages={m.chat} session={session} needLogin={needLogin} onSent={m.addChat} /></section>
                <section {...panel('ask', right === 'ask')}><Ask session={session} needLogin={needLogin} /></section>
              </div>
            </div>
            <AppActions match={m.match} state={m.state} />
          </>
        )}
      </main>

      <nav className="tabs" role="tablist" aria-label="Match centre" onKeyDown={arrows}>
        {TABS.map((t) => (
          <button key={t.id} id={`tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1} onClick={() => choose(t.id)}>
            <Icon name={t.id} /><span>{t.label}</span>
          </button>
        ))}
      </nav>
      <AuthDialog open={authOpen} onClose={() => setAuthOpen(false)} onSession={saveSession} />
    </>
  );
}
