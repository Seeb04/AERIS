import { useState } from 'react';

import { api } from '../../shared/api.js';
import { ROLE_LABELS, useViewer } from '../../shared/auth.jsx';
import { Card, PageHeader, SectionHeader } from '../../shared/ui.jsx';

export default function AccountPage() {
  const viewer = useViewer();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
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
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const type = show ? 'text' : 'password';

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Account"
        title="My account"
        context={`${viewer?.name ?? ''} · ${ROLE_LABELS[viewer?.role] ?? viewer?.role ?? ''}`}
      />

      <Card>
        <SectionHeader title="Profile" hint="Managed by an administrator" />
        <dl className="detail-list">
          <div>
            <dt>Name</dt>
            <dd>{viewer?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{viewer?.email ?? '—'}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{ROLE_LABELS[viewer?.role] ?? viewer?.role ?? '—'}</dd>
          </div>
          <div>
            <dt>Email verified</dt>
            <dd>{viewer?.emailVerified ? 'Yes' : 'No'}</dd>
          </div>
        </dl>
      </Card>

      <Card>
        <SectionHeader
          title="Change password"
          hint="You stay signed in on this device"
          action={
            <button type="button" className="link-button" onClick={() => setShow(!show)}>
              {show ? 'Hide passwords' : 'Show passwords'}
            </button>
          }
        />
        <form className="form-grid" onSubmit={submit}>
          <label className="field-label" htmlFor="account-current">
            Current password
          </label>
          <input
            id="account-current"
            className="field"
            type={type}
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
            type={type}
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
            type={type}
            value={form.confirm}
            onChange={(event) => setForm({ ...form, confirm: event.target.value })}
            required
          />
          {error ? <p className="form-error">{error}</p> : null}
          {notice ? <p className="card-footnote">{notice}</p> : null}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
