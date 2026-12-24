import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { api } from '../../shared/api.js';

function AuthShell({ kicker, title, copy, children }) {
  return (
    <div className="login-screen">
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
            Billing, records, and the bay floor in one administrative workspace.
          </p>
        </div>
        <div className="login-foot u-micro">Single facility · Fictional operations</div>
      </div>
      <div className="login-panel">
        <div className="login-form">
          <div className="login-head">
            <div className="u-micro">{kicker}</div>
            <h2>{title}</h2>
            <p>{copy}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function Links({ children }) {
  return <div className="auth-links">{children}</div>;
}

export function SignupPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (form.password !== form.confirm) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.auth.signup({
        name: form.name,
        email: form.email,
        password: form.password,
      });
      setSent(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      kicker="Staff access"
      title={sent ? 'Check your email' : 'Create an account'}
      copy={
        sent
          ? `We sent a verification link to ${form.email}. Open it to confirm your email, then sign in.`
          : 'Sign up with your name and email. We will send you a link to verify your email before you sign in.'
      }
    >
      {sent ? (
        <Links>
          <Link className="btn btn-primary btn-block" to="/login">
            Go to sign in
          </Link>
          <p className="card-footnote">
            Use the link in the email first. If it does not arrive, sign-in will offer to resend it.
          </p>
        </Links>
      ) : (
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="signup-name">
            Full name
          </label>
          <input
            id="signup-name"
            className="field"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            required
          />
          <label className="field-label" htmlFor="signup-email">
            Email
          </label>
          <input
            id="signup-email"
            className="field"
            type="email"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
            required
          />
          <label className="field-label" htmlFor="signup-password">
            Password (at least 10 characters)
          </label>
          <input
            id="signup-password"
            className="field"
            type="password"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
            minLength={10}
            required
          />
          <label className="field-label" htmlFor="signup-confirm">
            Confirm password
          </label>
          <input
            id="signup-confirm"
            className="field"
            type="password"
            value={form.confirm}
            onChange={(event) => setForm({ ...form, confirm: event.target.value })}
            required
          />
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Creating…' : 'Create account'}
          </button>
          <Links>
            <Link className="link-button" to="/login">
              Already have an account? Sign in
            </Link>
          </Links>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [state, setState] = useState({
    status: token ? 'working' : 'missing',
    error: null,
  });

  useEffect(() => {
    if (!token) {
      return undefined;
    }
    let active = true;
    api.auth
      .verifyEmail({ token })
      .then(
        (result) =>
          active && setState({ status: 'verified', pending: Boolean(result?.pending), error: null }),
      )
      .catch(
        (failure) => active && setState({ status: 'failed', error: failure.message }),
      );
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <AuthShell
      kicker="Account"
      title={
        state.status === 'verified'
          ? 'Email verified'
          : state.status === 'failed'
            ? 'This link did not work'
            : 'Verifying your email'
      }
      copy={
        state.status === 'verified'
          ? state.pending
            ? 'Your email is confirmed. An administrator still needs to approve the account before you can sign in.'
            : 'Your email is confirmed. You can sign in now.'
          : state.status === 'failed'
            ? state.error
            : state.status === 'missing'
              ? 'This page needs a verification link from your email.'
              : 'One moment…'
      }
    >
      <Links>
        <Link className="btn btn-primary btn-block" to="/login">
          Go to sign in
        </Link>
      </Links>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.auth.forgotPassword({ email });
      setSent(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      kicker="Account"
      title="Reset your password"
      copy={
        sent
          ? 'If that email belongs to an account, a reset link is on its way. It expires in one hour.'
          : 'Enter your account email and we will send a reset link.'
      }
    >
      {sent ? (
        <Links>
          <Link className="btn btn-primary btn-block" to="/login">
            Back to sign in
          </Link>
        </Links>
      ) : (
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="forgot-email">
            Email
          </label>
          <input
            id="forgot-email"
            className="field"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </button>
          <Links>
            <Link className="link-button" to="/login">
              Back to sign in
            </Link>
          </Links>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (form.password !== form.confirm) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.auth.resetPassword({ token, newPassword: form.password });
      setDone(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      kicker="Account"
      title={done ? 'Password changed' : 'Choose a new password'}
      copy={
        done
          ? 'All previous sessions were signed out. Use the new password to sign in.'
          : token
            ? 'Enter the new password for your account.'
            : 'This page needs a reset link from your email.'
      }
    >
      {done || !token ? (
        <Links>
          <Link className="btn btn-primary btn-block" to="/login">
            Go to sign in
          </Link>
        </Links>
      ) : (
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="reset-password">
            New password (at least 10 characters)
          </label>
          <input
            id="reset-password"
            className="field"
            type="password"
            value={form.password}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
            minLength={10}
            required
          />
          <label className="field-label" htmlFor="reset-confirm">
            Confirm password
          </label>
          <input
            id="reset-confirm"
            className="field"
            type="password"
            value={form.confirm}
            onChange={(event) => setForm({ ...form, confirm: event.target.value })}
            required
          />
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Saving…' : 'Save new password'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
