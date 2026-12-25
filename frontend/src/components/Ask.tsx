import { FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Session } from '../types';
import { Icon } from './Icon';

const SUGGESTIONS = ['Who is the top scorer?', "What's the score?", 'Who has the most wickets?', 'What happened last over?'];
const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

export function Ask({ session, needLogin }: { session: Session | null; needLogin: () => void }) {
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<{ q: string; a: string | null; failed?: boolean }[]>([]);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState('');
  const rec = useRef<any>(null);
  const busy = thread.some((t) => t.a === null);

  useEffect(() => () => { rec.current?.abort(); window.speechSynthesis?.cancel(); }, []);

  async function ask(q: string, spoken = false) {
    if (!session) return needLogin();
    if (!q.trim() || busy) return;
    setQuestion('');
    setThread((t) => [{ q, a: null }, ...t].slice(0, 8));
    let a: string, failed = false;
    try {
      a = (await api<{ answer: string }>('/matches/demo/ask', { token: session.token, body: { question: q } })).answer;
    } catch (e) {
      a = (e as Error).message;
      failed = true;
    }
    setThread((t) => t.map((x) => (x.a === null ? { q: x.q, a, failed } : x)));
    if (spoken && window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(a);
      u.lang = 'en-IN';
      window.speechSynthesis.speak(u);
    }
  }

  function listen() {
    if (!session) return needLogin();
    if (listening) return rec.current?.stop();
    setNote('');
    const r = new Recognition();
    rec.current = r;
    r.lang = 'en-IN';
    r.onresult = (e: any) => void ask(e.results[0][0].transcript, true);
    r.onerror = (e: any) => setNote(e.error === 'not-allowed' ? 'Allow microphone access to ask by voice.' : "I didn't catch that. Try again or type it.");
    r.onend = () => setListening(false);
    setListening(true);
    r.start();
  }

  const submit = (e: FormEvent) => { e.preventDefault(); void ask(question); };
  return (
    <div className="ask">
      <p className="note">Answers come only from this match's ball-by-ball data.</p>
      <form onSubmit={submit}>
        <label className="sr-only" htmlFor="ask-input">Your question</label>
        <input id="ask-input" value={question} maxLength={200} autoComplete="off" placeholder="Ask about this match" onChange={(e) => setQuestion(e.target.value)} />
        {Recognition && (
          <button type="button" className={listening ? 'mic on' : 'mic'} onClick={listen} aria-pressed={listening}>
            <Icon name="mic" /><span className="sr-only">{listening ? 'Stop listening' : 'Ask by voice'}</span>
          </button>
        )}
        <button className="primary" disabled={busy}>Ask</button>
      </form>
      <p className="form-error" role="alert">{note}</p>
      <div className="suggestions">
        {SUGGESTIONS.map((s) => <button key={s} onClick={() => ask(s)} disabled={busy}>{s}</button>)}
      </div>
      <ul className="answers" aria-live="polite">
        {thread.map((t, n) => (
          <li key={thread.length - n}>
            <p className="q">{t.q}</p>
            <p className={t.failed ? 'a form-error' : 'a'}>{t.a ?? 'Checking the scorebook…'}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
