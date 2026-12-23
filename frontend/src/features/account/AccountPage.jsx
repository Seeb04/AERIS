import { useState } from 'react';

import { api } from '../../shared/api.js';
import { ROLE_LABELS, useViewer } from '../../shared/auth.jsx';
import { Card, Modal, PageHeader, SectionHeader } from '../../shared/ui.jsx';

const EMPTY_EMAIL = { newEmail: '', currentPassword: '' };
const EMPTY_PASSWORD = { currentPassword: '', newPassword: '', confirm: '' };

export default function AccountPage() {
  const viewer = useViewer();
  const [emailOpen, setEmailOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  const [emailForm, setEmailForm] = useState(EMPTY_EMAIL);
  const [emailNotice, setEmailNotice] = useState(null);
  const [emailError, setEmailError] = useState(null);
  const [emailBusy, setEmailBusy] = useState(false);

  const [form, setForm] = useState(EMPTY_PASSWORD);
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState(null);
  const [verifyError, setVerifyError] = useState(null);

  const closeEmail = () => {
    setEmailOpen(false);
    setEmailForm(EMPTY_EMAIL);
    setEmailNotice(null);
    setEmailError(null);
  };

  const closePassword = () => {
    setPasswordOpen(false);
    setForm(EMPTY_PASSWORD);
    setNotice(null);
    setError(null);
  };

  const submitEmail = async (event) => {
    event.preventDefault();
    setEmailBusy(true);
    setEmailError(null);
    setEmailNotice(null);
    try {
      const result = await api.auth.changeEmail(emailForm);
      setEmailNotice(
        `Confirmation link sent to ${result.pendingEmail}. The change applies once you open it.`,
      );
      setEmailForm(EMPTY_EMAIL);
    } catch (failure) {
      setEmailError(failure.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const submitPassword = async (event) => {
    event.preventDefault();
    if (form.newPassword !== form.confirm) {
      setError('The new passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.auth.changePassword({
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setNotice('Password changed.');
      setForm(EMPTY_PASSWORD);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const sendVerification = async () => {
    setVerifyBusy(true);
    setVerifyError(null);
    setVerifyNotice(null);
    try {
      const result = await api.auth.sendVerification();
      setVerifyNotice(
        result.emailVerified
          ? 'This email is already verified.'
          : `Verification link sent to ${viewer?.email ?? 'your email'}.`,
      );
    } catch (failure) {
      setVerifyError(failure.message);
    } finally {
      setVerifyBusy(false);
    }
  };

  const passwordType = show ? 'text' : 'password';

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Account"
        title="My account"
        context={`${viewer?.name ?? ''} · ${ROLE_LABELS[viewer?.role] ?? viewer?.role ?? ''}`}
      />

      <Card>
        <SectionHeader title="Profile" hint="Identity and sign-in details" />
        <dl className="detail-list account-detail">
          <div>
            <dt>Name</dt>
            <dd>{viewer?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>
              <span>{viewer?.email ?? '—'}</span>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setEmailOpen(true)}
              >
                Change email
              </button>
            </dd>
          </div>
          <div>
            <dt>Password</dt>
            <dd>
              <span aria-hidden="true">••••••••</span>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setPasswordOpen(true)}
              >
                Change password
              </button>
            </dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{ROLE_LABELS[viewer?.role] ?? viewer?.role ?? '—'}</dd>
          </div>
          <div>
            <dt>Email verified</dt>
            <dd>
              <span>{viewer?.emailVerified ? 'Yes' : 'No'}</span>
              {viewer?.emailVerified ? null : (
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={sendVerification}
                  disabled={verifyBusy}
                >
                  {verifyBusy ? 'Sending…' : 'Verify email'}
                </button>
              )}
            </dd>
          </div>
          {viewer?.pendingEmail ? (
            <div>
              <dt>Pending email</dt>
              <dd>{viewer.pendingEmail} · waiting for confirmation</dd>
            </div>
          ) : null}
        </dl>
        {verifyNotice ? <p className="card-footnote">{verifyNotice}</p> : null}
        {verifyError ? <p className="form-error">{verifyError}</p> : null}
      </Card>

      <Modal
        open={emailOpen}
        title="Change email"
        micro="A confirmation link is sent to the new address before it takes effect"
        onClose={closeEmail}
      >
        <form className="form-grid" onSubmit={submitEmail}>
          <label className="field-label" htmlFor="account-new-email">
            New email
          </label>
          <input
            id="account-new-email"
            className="field"
            type="email"
            value={emailForm.newEmail}
            onChange={(event) => setEmailForm({ ...emailForm, newEmail: event.target.value })}
            required
          />
          <label className="field-label" htmlFor="account-email-password">
            Current password
          </label>
          <input
            id="account-email-password"
            className="field"
            type="password"
            value={emailForm.currentPassword}
            onChange={(event) =>
              setEmailForm({ ...emailForm, currentPassword: event.target.value })
            }
            required
          />
          {emailError ? <p className="form-error">{emailError}</p> : null}
          {emailNotice ? <p className="card-footnote">{emailNotice}</p> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={closeEmail}>
              Close
            </button>
            <button type="submit" className="btn btn-primary" disabled={emailBusy}>
              {emailBusy ? 'Sending…' : 'Send confirmation link'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={passwordOpen}
        title="Change password"
        micro="You stay signed in on this device"
        onClose={closePassword}
      >
        <form className="form-grid" onSubmit={submitPassword}>
          <div className="form-actions">
            <button
              type="button"
              className="link-button"
              onClick={() => setShow(!show)}
            >
              {show ? 'Hide passwords' : 'Show passwords'}
            </button>
          </div>
          <label className="field-label" htmlFor="account-current">
            Current password
          </label>
          <input
            id="account-current"
            className="field"
            type={passwordType}
            value={form.currentPassword}
            onChange={(event) => setForm({ ...form, currentPassword: event.target.value })}
            required
          />
          <label className="field-label" htmlFor="account-new">
            New password (at least 10 characters)
          </label>
          <input
            id="account-new"
            className="field"
            type={passwordType}
            value={form.newPassword}
            onChange={(event) => setForm({ ...form, newPassword: event.target.value })}
            minLength={10}
            required
          />
          <label className="field-label" htmlFor="account-confirm">
            Confirm new password
          </label>
          <input
            id="account-confirm"
            className="field"
            type={passwordType}
            value={form.confirm}
            onChange={(event) => setForm({ ...form, confirm: event.target.value })}
            required
          />
          {error ? <p className="form-error">{error}</p> : null}
          {notice ? <p className="card-footnote">{notice}</p> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={closePassword}>
              Close
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
