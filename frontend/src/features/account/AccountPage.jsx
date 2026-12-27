import { useState } from 'react';

import { api } from '../../shared/api.js';
import { ROLE_LABELS, useAuth, useViewer } from '../../shared/auth.jsx';
import { isReadOnly } from '../../shared/permissions.js';
import { Card, Modal, PageHeader, SectionHeader, StatusTag } from '../../shared/ui.jsx';

const EMPTY_EMAIL = { newEmail: '', currentPassword: '' };
const EMPTY_PASSWORD = { currentPassword: '', newPassword: '', confirm: '' };

function formatRequestedAt(value) {
  if (!value) {
    return null;
  }
  return new Date(value).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function AccountPage() {
  const viewer = useViewer();
  const readOnly = isReadOnly(viewer?.role);
  const { refresh } = useAuth();
  const [emailOpen, setEmailOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [roleChoice, setRoleChoice] = useState('');
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleNotice, setRoleNotice] = useState(null);
  const [roleError, setRoleError] = useState(null);
  const [roleActionError, setRoleActionError] = useState(null);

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

  const closeRole = () => {
    setRoleOpen(false);
    setRoleError(null);
  };

  const openRole = () => {
    const next = Object.keys(ROLE_LABELS).find((role) => role !== viewer?.role) ?? '';
    setRoleChoice(next);
    setRoleError(null);
    setRoleNotice(null);
    setRoleActionError(null);
    setRoleOpen(true);
  };

  const cancelRole = async () => {
    setRoleBusy(true);
    setRoleActionError(null);
    setRoleNotice(null);
    try {
      await api.auth.cancelRoleRequest();
      await refresh();
      setRoleNotice('Role request cancelled.');
    } catch (failure) {
      setRoleActionError(failure.message);
    } finally {
      setRoleBusy(false);
    }
  };

  const submitRole = async (event) => {
    event.preventDefault();
    setRoleBusy(true);
    setRoleError(null);
    setRoleNotice(null);
    try {
      await api.auth.requestRoleChange({ role: roleChoice });
      await refresh();
      setRoleOpen(false);
      setRoleNotice(
        `Role change to ${ROLE_LABELS[roleChoice]} requested. An administrator will review it.`,
      );
    } catch (failure) {
      setRoleError(failure.message);
    } finally {
      setRoleBusy(false);
    }
  };

  const passwordType = show ? 'text' : 'password';
  const otherRoles = Object.entries(ROLE_LABELS).filter(([value]) => value !== viewer?.role);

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
              <span>{viewer?.email ?? '–'}</span>
              {readOnly ? null : (
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={() => setEmailOpen(true)}
                >
                  Change email
                </button>
              )}
            </dd>
          </div>
          <div>
            <dt>Password</dt>
            <dd>
              <span aria-hidden="true">••••••••</span>
              {readOnly ? null : (
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={() => setPasswordOpen(true)}
                >
                  Change password
                </button>
              )}
            </dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>
              <span>{ROLE_LABELS[viewer?.role] ?? viewer?.role ?? '–'}</span>
              {readOnly ? null : (
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={openRole}
                >
                  Request role change
                </button>
              )}
            </dd>
          </div>
          {viewer?.requestedRole ? (
            <div>
              <dt>Role request</dt>
              <dd>
                <span>{ROLE_LABELS[viewer.requestedRole] ?? viewer.requestedRole}</span>
                <StatusTag tone="requested">Pending approval</StatusTag>
                {viewer.roleRequestedAt ? (
                  <span className="u-micro">
                    Requested {formatRequestedAt(viewer.roleRequestedAt)}
                  </span>
                ) : null}
                {readOnly ? null : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    onClick={cancelRole}
                    disabled={roleBusy}
                  >
                    {roleBusy ? 'Cancelling…' : 'Cancel request'}
                  </button>
                )}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>Email verified</dt>
            <dd>
              <span>{viewer?.emailVerified ? 'Yes' : 'No'}</span>
              {viewer?.emailVerified || readOnly ? null : (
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
        {roleActionError ? <p className="form-error">{roleActionError}</p> : null}
        {roleNotice ? <p className="card-footnote">{roleNotice}</p> : null}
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
        open={roleOpen}
        title="Request role change"
        micro="An administrator reviews the request before your role changes"
        onClose={closeRole}
      >
        <form className="form-grid" onSubmit={submitRole}>
          <label className="field-label" htmlFor="account-role">
            Requested role
          </label>
          <select
            id="account-role"
            className="field"
            value={roleChoice}
            onChange={(event) => setRoleChoice(event.target.value)}
            required
          >
            {otherRoles.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {roleError ? <p className="form-error">{roleError}</p> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={closeRole}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={roleBusy || !roleChoice}>
              {roleBusy ? 'Sending…' : 'Send request'}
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
