import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { useAuth } from '../../shared/auth.jsx';
import ThemeToggle from '../../shared/ThemeToggle.jsx';
import { HOME_BY_ROLE } from '../../app/navigation.js';

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await signIn({ email: email.trim(), password });
      const next = searchParams.get('next');
      navigate(next && next.startsWith('/') ? next : HOME_BY_ROLE[user.role] ?? '/');
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <ThemeToggle className="theme-toggle-floating" />
      <div className="login-brand">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            A
          </span>
          <div>
            <div className="brand-name">AERIS</div>
            <div className="brand-sub u-micro">MRO Management</div>
          </div>
        </div>
        <div>
          <h1 className="login-title">A working livery for aircraft maintenance.</h1>
          <p className="login-copy">
            Billing, records, and the bay floor in one administrative workspace. Every number
            shown here belongs to a fictional dataset.
          </p>
        </div>
        <div className="login-foot u-micro">Single facility · Fictional operations</div>
      </div>

      <div className="login-panel">
        <form className="login-form" onSubmit={submit}>
          <div className="login-head">
            <div className="u-micro">Staff access</div>
            <h2>Sign in</h2>
            <p>Accounts are created by an administrator. There is no public registration.</p>
          </div>

          <label className="field-label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className="field"
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <label className="field-label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            className="field"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />

          {error ? <p className="form-error">{error}</p> : null}

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <div className="auth-links">
            <Link className="link-button" to="/forgot-password">
              Forgot password?
            </Link>
            <Link className="link-button" to="/signup">
              Create an account
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
