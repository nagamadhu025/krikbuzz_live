import { FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { ChatMessage, Session } from '../types';
import { Icon } from './Icon';

const hue = (id: number) => (id * 67) % 360;

export function Chat({ messages, session, needLogin, onSent }: { messages: ChatMessage[] | null; session: Session | null; needLogin: () => void; onSent: (m: ChatMessage) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    if (stick.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!session) return needLogin();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const d = await api<{ message: ChatMessage }>('/matches/demo/chat', { token: session.token, body: { text } });
      stick.current = true;
      onSent(d.message);
      setText('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div className="log" ref={log} role="log" aria-label="Fan chat" tabIndex={0}
        onScroll={(e) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 60; }}>
        {messages === null ? <div className="skeleton" /> : messages.length === 0 ? (
          <p className="empty">The stands are quiet. Say something about the last ball.</p>
        ) : messages.map((m) => (
          <p key={m.id} className={m.userId === session?.user.id ? 'msg own' : 'msg'}>
            <strong style={{ color: `hsl(${hue(m.userId)} 65% 36%)` }}>{m.name}</strong>
            <span>{m.text}</span>
          </p>
        ))}
      </div>
      <p className="form-error" role="alert">{error}</p>
      <form onSubmit={send}>
        <label className="sr-only" htmlFor="chat-input">Message</label>
        <input id="chat-input" value={text} maxLength={300} autoComplete="off" onChange={(e) => setText(e.target.value)}
          placeholder={session ? 'Cheer, argue, react' : 'Log in to join the chat'} />
        <button className="primary" disabled={busy}><Icon name="send" /><span className="sr-only">Send message</span></button>
      </form>
    </div>
  );
}
