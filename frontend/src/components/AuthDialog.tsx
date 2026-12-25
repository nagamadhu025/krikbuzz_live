import { FormEvent, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Session } from '../types';

export function AuthDialog({ open, onClose, onSession }: { open: boolean; onClose: () => void; onSession: (s: Session) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
    if (!open && ref.current?.open) ref.current.close();
  }, [open]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSession(await api<Session>(`/auth/${mode}`, { body: Object.fromEntries(new FormData(e.currentTarget)) }));
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="auth-title">
      <form onSubmit={submit}>
        <h2 id="auth-title">{mode === 'signup' ? 'Join the stands' : 'Welcome back'}</h2>
        <p className="note">Predict overs, chat with fans and ask the match.</p>
        {mode === 'signup' && <label>Name<input name="name" required maxLength={40} autoComplete="nickname" /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={6} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></label>
        <p className="form-error" role="alert">{error}</p>
        <button className="primary" disabled={busy}>{mode === 'signup' ? 'Create account' : 'Log in'}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); }}>
          {mode === 'signup' ? 'I already have an account' : 'Create a new account'}
        </button>
        <button type="button" className="link" onClick={onClose}>Keep watching without an account</button>
      </form>
    </dialog>
  );
}
