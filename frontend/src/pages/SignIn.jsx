import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../AuthContext';

export default function SignIn() {
  const { user, login, register, confirm, resend } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const requested = params.get('next');
  const next = requested && requested.startsWith('/') && !requested.startsWith('//') ? requested : '/account';

  const [mode, setMode] = useState('signin'); // signin | signup | confirm
  const [form, setForm] = useState({ name: '', email: '', password: '', code: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => { if (user) navigate(next, { replace: true }); }, [user, next, navigate]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function run(action) {
    setBusy(true); setError(''); setInfo('');
    try { await action(); } catch (e) { setError(e.message || 'Something went wrong.'); } finally { setBusy(false); }
  }

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'signin') {
        const res = await login(form.email, form.password);
        if (res.needsConfirm) {
          setMode('confirm');
          setInfo('Your email is not verified yet. Enter the code we sent you.');
        } else if (res.error) setError(res.error);
      } else if (mode === 'signup') {
        await register(form);
        setMode('confirm');
        setInfo('We emailed you a verification code. It can take a minute and may land in spam.');
      } else {
        await confirm(form.email, form.code);
        const res = await login(form.email, form.password);
        if (res.error) setError(res.error);
      }
    });
  };

  const title = mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create an account' : 'Verify your email';

  return (
    <section className="auth-card">
      <h1>{title}</h1>
      {mode === 'signup' && (
        <p className="muted">New accounts start as volunteers. Collection managers, shelter representatives and
          administrators are approved separately.</p>
      )}
      <form onSubmit={submit} noValidate={false}>
        {mode === 'signup' && (
          <label className="field">
            <span>Full name</span>
            <input value={form.name} onChange={set('name')} required autoComplete="name" maxLength={100} />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input type="email" value={form.email} onChange={set('email')} required autoComplete="email" />
        </label>
        {mode !== 'confirm' && (
          <label className="field">
            <span>Password</span>
            <input type="password" value={form.password} onChange={set('password')} required
                   autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength={mode === 'signup' ? 10 : undefined} />
            {mode === 'signup' && <small className="muted">At least 10 characters, with upper case, lower case and a number.</small>}
          </label>
        )}
        {mode === 'confirm' && (
          <label className="field">
            <span>Verification code</span>
            <input value={form.code} onChange={set('code')} required inputMode="numeric" autoComplete="one-time-code" />
          </label>
        )}

        <div aria-live="polite">
          {error && <p className="notice notice-bad" role="alert">{error}</p>}
          {info && <p className="notice notice-info">{info}</p>}
        </div>

        <button className="btn btn-primary wide" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'confirm' ? 'Verify and sign in' : title}
        </button>
      </form>

      <p className="auth-switch">
        {mode === 'signin' && (<>New here? <button className="link" onClick={() => { setMode('signup'); setError(''); }}>Create an account</button></>)}
        {mode === 'signup' && (<>Already registered? <button className="link" onClick={() => { setMode('signin'); setError(''); }}>Sign in</button></>)}
        {mode === 'confirm' && (
          <button className="link" onClick={() => run(async () => { await resend(form.email); setInfo('A new code is on its way.'); })}>
            Send a new code
          </button>
        )}
      </p>
    </section>
  );
}