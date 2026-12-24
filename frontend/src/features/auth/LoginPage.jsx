import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { useAuth } from '../../shared/auth.jsx';
import ThemeToggle from '../../shared/ThemeToggle.jsx';
import { HOME_BY_ROLE } from '../../app/navigation.js';
import { api } from '../../shared/api.js';

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [errorCode, setErrorCode] = useState(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNotice, setResendNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setErrorCode(null);
    setResendNotice(null);
    try {
      const user = await signIn({ email: email.trim(), password });
      const next = searchParams.get('next');
      navigate(next && next.startsWith('/') ? next : HOME_BY_ROLE[user.role] ?? '/');
    } catch (failure) {
      setError(failure.message);
      setErrorCode(failure.code ?? null);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setResendBusy(true);
    setResendNotice(null);
    try {
      await api.auth.resendVerification({ email: email.trim() });
      setResendNotice('If that account still needs verification, a new link is on its way.');
    } catch (failure) {
      setResendNotice(failure.message);
    } finally {
      setResendBusy(false);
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
            <p>Sign in to your account, or create one if you are new here.</p>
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
          {errorCode === 'EMAIL_NOT_VERIFIED' ? (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={resend}
                disabled={resendBusy}
              >
                {resendBusy ? 'Sending…' : 'Resend verification email'}
              </button>
              {resendNotice ? <p className="card-footnote">{resendNotice}</p> : null}
            </>
          ) : null}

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
