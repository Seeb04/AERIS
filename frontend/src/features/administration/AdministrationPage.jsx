import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { ROLE_LABELS, useViewer, useViewerRole } from '../../shared/auth.jsx';
import { isReadOnly } from '../../shared/permissions.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  Card,
  DataTable,
  EmptyState,
  Modal,
  PageHeader,
  SectionHeader,
  StatusTag,
  BlockSkeleton,
  TableSkeleton,
  Tabs,
} from '../../shared/ui.jsx';

function formatDate(value) {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function AddStaffModal({ open, onClose, onDone, technicians }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'technician',
    technicianId: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.users.create({
        ...form,
        technicianId: form.role === 'technician' && form.technicianId ? form.technicianId : undefined,
      });
      setForm({ name: '', email: '', password: '', role: 'technician', technicianId: '' });
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="Add staff account" micro="Administration" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field-label" htmlFor="staff-name">
          Name
        </label>
        <input
          id="staff-name"
          className="field"
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
          required
        />

        <label className="field-label" htmlFor="staff-email">
          Email
        </label>
        <input
          id="staff-email"
          className="field"
          type="email"
          value={form.email}
          onChange={(event) => setForm({ ...form, email: event.target.value })}
          required
        />

        <label className="field-label" htmlFor="staff-password">
          Temporary password
        </label>
        <input
          id="staff-password"
          className="field"
          type="password"
          minLength={10}
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
          required
        />

        <label className="field-label" htmlFor="staff-role">
          Application role
        </label>
        <select
          id="staff-role"
          className="field"
          value={form.role}
          onChange={(event) => setForm({ ...form, role: event.target.value })}
        >
          {Object.entries(ROLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>

        {form.role === 'technician' ? (
          <>
            <label className="field-label" htmlFor="staff-technician">
              Linked technician record
            </label>
            <select
              id="staff-technician"
              className="field"
              value={form.technicianId}
              onChange={(event) => setForm({ ...form, technicianId: event.target.value })}
            >
              <option value="">Not linked</option>
              {technicians.map((technician) => (
                <option key={technician.id} value={technician.id}>
                  {technician.code} · {technician.name}
                </option>
              ))}
            </select>
          </>
        ) : null}

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Create account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StaffDetailView({ user, technicians, onBack, onEdit, onReset, onDisable, onApproveRole, onRejectRole, busy, isSelf, canWrite }) {
  const linked = technicians.find(
    (technician) => String(technician.id) === String(user.technicianId),
  );
  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        ← All staff accounts
      </button>
      <PageHeader
        breadcrumb={`Administration / ${user.name}`}
        title={user.name}
        context={`${ROLE_LABELS[user.role] ?? user.role} · ${user.email}`}
        actions={
          <>
            {canWrite && !isSelf ? (
              <button type="button" className="btn btn-secondary" onClick={onEdit}>
                Edit account
              </button>
            ) : null}
            {canWrite && !isSelf && user.requestedRole ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={onApproveRole}
                >
                  Approve role
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={onRejectRole}
                >
                  Reject role request
                </button>
              </>
            ) : null}
            {canWrite ? (
              <button type="button" className="btn btn-secondary" onClick={onReset}>
                Reset password
              </button>
            ) : null}
            {canWrite && !isSelf && user.status === 'active' ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={onDisable}
              >
                Disable account
              </button>
            ) : null}
          </>
        }
      />

      {isSelf ? (
        <Alert tone="info" title="This is your signed-in administrator account">
          Role and status changes are disabled here to prevent locking yourself out. Sign in as
          another administrator to change this account.
        </Alert>
      ) : null}

      <Card>
        <SectionHeader title="Staff overview" hint="Identity and application access" />
        <dl className="detail-list">
          <div>
            <dt>Name</dt>
            <dd>{user.name}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Staff ID</dt>
            <dd className="u-mono">{String(user.id).slice(-6).toUpperCase()}</dd>
          </div>
          <div>
            <dt>Application role</dt>
            <dd>{ROLE_LABELS[user.role] ?? user.role}</dd>
          </div>
          {user.requestedRole ? (
            <div>
              <dt>Requested role</dt>
              <dd>{ROLE_LABELS[user.requestedRole] ?? user.requestedRole} · waiting for approval</dd>
            </div>
          ) : null}
          <div>
            <dt>Status</dt>
            <dd>
              <StatusTag tone={user.status === 'active' ? 'approved' : 'draft'}>
                {user.status === 'active' ? 'Active' : 'Disabled'}
              </StatusTag>
            </dd>
          </div>
          <div>
            <dt>Linked technician record</dt>
            <dd>
              {linked ? (
                <Link className="link-button" to={`/resources/${linked.id}`}>
                  {linked.code} · {linked.name}
                </Link>
              ) : (
                'Not linked'
              )}
            </dd>
          </div>
        </dl>
      </Card>

      <Card>
        <SectionHeader
          title="Access notes"
          hint="Application roles and technician qualifications stay separate"
        />
        <p className="card-footnote">
          Changing this account's application role does not change recorded technician
          qualifications. Assignment eligibility remains governed by the linked Resource record and
          the backend.
        </p>
      </Card>
    </>
  );
}

export default function AdministrationPage() {
  const navigate = useNavigate();
  const { userId } = useParams();
  const viewer = useViewer();
  const canWrite = !isReadOnly(useViewerRole());
  const [tab, setTab] = useState('Staff Accounts');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [userSearch, setUserSearch] = useState('');
  const [auditQuery, setAuditQuery] = useState('');
  const [userRole, setUserRole] = useState('');
  const [userStatus, setUserStatus] = useState('');
  const [editing, setEditing] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    role: 'technician',
    status: 'active',
    technicianId: '',
  });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetSaving, setResetSaving] = useState(false);
  const [resetError, setResetError] = useState(null);
  const [newCategory, setNewCategory] = useState('');
  const [newCategoryQualification, setNewCategoryQualification] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState(null);

  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.users.list({
          search: userSearch.trim() || undefined,
          role: userRole || undefined,
          status: userStatus || undefined,
        }),
        api.auditLogs(),
        api.reference.qualifications(),
        api.reference.activityCategories(),
        api.resources.list({ type: 'technician' }),
      ]),
    [userSearch, userRole, userStatus],
  );

  const users = data?.[0] ?? [];
  const auditLogs = data?.[1] ?? [];
  const qualifications = data?.[2] ?? [];
  const categories = data?.[3] ?? [];
  const technicians = data?.[4] ?? [];

  const filteredAuditLogs = useMemo(() => {
    const needle = auditQuery.trim().toLowerCase();
    return auditLogs.filter((row) =>
      [row.action, row.actorRole, row.entityType, row.entityId]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [auditLogs, auditQuery]);

  const staffDirectory = useResource(
    () => (userId ? api.users.list() : Promise.resolve([])),
    [userId],
  );
  const selectedUser = userId
    ? users.find((user) => String(user.id) === String(userId)) ??
      (staffDirectory.data ?? []).find((user) => String(user.id) === String(userId))
    : null;

  const addCategory = async (event) => {
    event.preventDefault();
    setSavingCategory(true);
    setCategoryError(null);
    try {
      await api.reference.createActivityCategory(newCategory, newCategoryQualification);
      setNewCategory('');
      setNewCategoryQualification('');
      await reload();
    } catch (failure) {
      setCategoryError(failure.message);
    } finally {
      setSavingCategory(false);
    }
  };

  const disable = async (user) => {
    setBusyId(user.id);
    setActionError(null);
    try {
      await api.users.disable(user.id);
      await reload();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setBusyId(null);
    }
  };

  const resolveRoleRequest = async (user, approve) => {
    setBusyId(user.id);
    setActionError(null);
    try {
      if (approve) {
        await api.users.approveRoleRequest(user.id);
      } else {
        await api.users.rejectRoleRequest(user.id);
      }
      await reload();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = (user) => {
    setEditing(user);
    setEditForm({
      name: user.name,
      role: user.role,
      status: user.status,
      technicianId: user.technicianId ?? '',
    });
    setEditError(null);
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    setEditSaving(true);
    setEditError(null);
    try {
      await api.users.update(editing.id, {
        name: editForm.name,
        role: editForm.role,
        status: editForm.status,
        technicianId:
          editForm.role === 'technician' ? editForm.technicianId || null : null,
      });
      setEditing(null);
      await reload();
    } catch (failure) {
      setEditError(failure.message);
    } finally {
      setEditSaving(false);
    }
  };

  const saveReset = async (event) => {
    event.preventDefault();
    setResetSaving(true);
    setResetError(null);
    try {
      await api.users.resetPassword(resetting.id, newPassword);
      setResetting(null);
      setNewPassword('');
    } catch (failure) {
      setResetError(failure.message);
    } finally {
      setResetSaving(false);
    }
  };

  return (
    <div className="page">
      {userId ? (
        selectedUser ? (
          <StaffDetailView
            user={selectedUser}
            technicians={technicians}
            busy={busyId === selectedUser.id}
            canWrite={canWrite}
            isSelf={Boolean(viewer && String(viewer.id) === String(selectedUser.id))}
            onBack={() => navigate('/administration')}
            onEdit={() => openEdit(selectedUser)}
            onReset={() => {
              setResetting(selectedUser);
              setNewPassword('');
              setResetError(null);
            }}
            onDisable={() => disable(selectedUser)}
            onApproveRole={() => resolveRoleRequest(selectedUser, true)}
            onRejectRole={() => resolveRoleRequest(selectedUser, false)}
          />
        ) : status === 'loading' || staffDirectory.status === 'loading' ? (
          <BlockSkeleton lines={5} />
        ) : (
          <Alert tone="conflict" title="Staff account not found">
            This account is not available in the staff directory.
          </Alert>
        )
      ) : (
        <>
      <PageHeader
        breadcrumb="Administration"
        title="Administration"
        context="Staff access roles, reference data and administrative history"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              Add staff
            </button>
          ) : undefined
        }
      />

      <div className="resource-filters">
        <input
          className="field search"
          placeholder="Search staff by name or email"
          value={userSearch}
          onChange={(event) => setUserSearch(event.target.value)}
        />
        <select
          className="field"
          aria-label="Role filter"
          value={userRole}
          onChange={(event) => setUserRole(event.target.value)}
        >
          <option value="">All roles</option>
          {Object.entries(ROLE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select
          className="field"
          aria-label="Status filter"
          value={userStatus}
          onChange={(event) => setUserStatus(event.target.value)}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending approval</option>
          <option value="disabled">Disabled</option>
        </select>
      </div>

      <Card className="summary-strip">
        <div>
          <span className="summary-label">Total accounts</span>
          <span className="summary-value u-tabular">{users.length}</span>
        </div>
        <div>
          <span className="summary-label">Active</span>
          <span className="summary-value u-tabular">
            {users.filter((user) => user.status === 'active').length}
          </span>
        </div>
        <div>
          <span className="summary-label">Disabled</span>
          <span className="summary-value u-tabular">
            {users.filter((user) => user.status === 'disabled').length}
          </span>
        </div>
      </Card>

      <Tabs
        items={['Staff Accounts', 'Reference Data', 'Activity History']}
        active={tab}
        onChange={setTab}
      />

      <Card>
        {status === 'loading' ? <TableSkeleton columns={5} /> : null}

        {status === 'error' ? (
          <Alert
            tone="conflict"
            title="Could not load administration"
            action={
              <button type="button" className="link-button" onClick={reload}>
                Retry
              </button>
            }
          >
            {error?.message}
          </Alert>
        ) : null}

        {status === 'ready' && tab === 'Staff Accounts' ? (
          users.length === 0 ? (
            <EmptyState title="No staff accounts" />
          ) : (
            <DataTable
              columns={[
                {
                  key: 'name',
                  label: 'Name',
                  render: (row) => (
                    <Link className="link-button" to={`/administration/users/${row.id}`}>
                      {row.name}
                    </Link>
                  ),
                },
                { key: 'email', label: 'Email' },
                {
                  key: 'role',
                  label: 'Application role',
                  render: (row) => (
                    <span>
                      {ROLE_LABELS[row.role] ?? row.role}
                      {row.requestedRole ? (
                        <span className="u-micro">
                          {' '}
                          · requested {ROLE_LABELS[row.requestedRole] ?? row.requestedRole}
                        </span>
                      ) : null}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  label: 'Status',
                  render: (row) => (
                    <StatusTag
                      tone={
                        row.status === 'active'
                          ? 'approved'
                          : row.status === 'pending'
                            ? 'conflict'
                            : 'draft'
                      }
                    >
                      {row.status === 'active'
                        ? 'Active'
                        : row.status === 'pending'
                          ? 'Pending'
                          : 'Disabled'}
                    </StatusTag>
                  ),
                },
                {
                  key: 'actions',
                  label: '',
                  align: 'right',
                  render: (row) => {
                    if (!canWrite) {
                      return null;
                    }
                    const isSelfRow =
                      viewer && String(viewer.id) === String(row.id);
                    return (
                      <span className="row-actions">
                        {!isSelfRow && row.requestedRole ? (
                          <>
                            <button
                              type="button"
                              className="link-button"
                              disabled={busyId === row.id}
                              onClick={() => resolveRoleRequest(row, true)}
                            >
                              Approve role
                            </button>
                            <button
                              type="button"
                              className="link-button"
                              disabled={busyId === row.id}
                              onClick={() => resolveRoleRequest(row, false)}
                            >
                              Reject role
                            </button>
                          </>
                        ) : null}
                        {isSelfRow ? (
                          <span className="u-micro">Current account</span>
                        ) : (
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => openEdit(row)}
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => {
                            setResetting(row);
                            setNewPassword('');
                            setResetError(null);
                          }}
                        >
                          Reset password
                        </button>
                        {!isSelfRow && row.status === 'pending' ? (
                          <button
                            type="button"
                            className="link-button"
                            disabled={busyId === row.id}
                            onClick={() => openEdit({ ...row, status: 'active' })}
                          >
                            Approve
                          </button>
                        ) : null}
                        {!isSelfRow && row.status === 'active' ? (
                          <button
                            type="button"
                            className="link-button"
                            disabled={busyId === row.id}
                            onClick={() => disable(row)}
                          >
                            Disable
                          </button>
                        ) : null}
                      </span>
                    );
                  },
                },
              ]}
              rows={users}
            />
          )
        ) : null}

        {status === 'ready' && tab === 'Reference Data' ? (
          <>
            <div className="dashboard-split">
              <div>
                <h3>Technician qualifications</h3>
                <p className="section-hint">Used by task staffing requirements and the Resources filters.</p>
                {qualifications.length === 0 ? (
                  <EmptyState title="No qualifications recorded" />
                ) : (
                  <DataTable
                    columns={[
                      { key: 'name', label: 'Qualification' },
                      { key: 'source', label: 'Source', render: () => 'Technician records' },
                    ]}
                    rows={qualifications.map((name) => ({ name, source: 'Technician records' }))}
                  />
                )}
              </div>
              <div>
                <h3>Activity categories</h3>
                <p className="section-hint">Filtered by qualification in technician assignment forms.</p>
                {canWrite ? (
                <form className="inline-form" onSubmit={addCategory}>
                  <input
                    className="field"
                    placeholder="New activity category"
                    value={newCategory}
                    onChange={(event) => setNewCategory(event.target.value)}
                    required
                  />
                  <select
                    className="field"
                    aria-label="Activity qualification"
                    value={newCategoryQualification}
                    onChange={(event) => setNewCategoryQualification(event.target.value)}
                  >
                    <option value="">Any qualification</option>
                    {qualifications.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="btn btn-secondary" disabled={savingCategory}>
                    {savingCategory ? 'Saving…' : 'Add'}
                  </button>
                </form>
                ) : null}
                {categoryError ? <p className="form-error">{categoryError}</p> : null}
                {categories.length === 0 ? (
                  <EmptyState title="No activity categories" />
                ) : (
                  <DataTable
                    columns={[
                      { key: 'name', label: 'Category' },
                      {
                        key: 'qualification',
                        label: 'Qualification',
                        render: (row) => row.qualification ?? 'Any',
                      },
                    ]}
                    rows={categories}
                  />
                )}
              </div>
            </div>
            <h3 className="reference-roles">Application roles</h3>
            <p className="section-hint">Access is enforced by the backend, not only by the UI.</p>
            <DataTable
              columns={[
                { key: 'role', label: 'Role' },
                { key: 'scope', label: 'Main scope' },
              ]}
              rows={[
                { role: 'MRO Manager', scope: 'Work orders, scheduling, approvals' },
                { role: 'Technician', scope: 'Assigned tasks and progress' },
                { role: 'Inventory/Finance', scope: 'Parts, invoices, payments' },
                { role: 'Administrator', scope: 'Accounts, roles, reference data' },
                { role: 'Viewer (read-only)', scope: 'Reads everything; changes nothing' },
              ]}
            />
          </>
        ) : null}

        {status === 'ready' && tab === 'Activity History' ? (
          <>
            <div className="toolbar">
              <input
                className="field search"
                placeholder="Search activity by action, role or record"
                value={auditQuery}
                onChange={(event) => setAuditQuery(event.target.value)}
              />
            </div>
            {filteredAuditLogs.length === 0 ? (
              <EmptyState
                title={
                  auditLogs.length
                    ? 'No activity matches'
                    : 'No administrative activity recorded'
                }
              />
            ) : (
              <DataTable
                columns={[
                  { key: 'createdAt', label: 'Recorded', render: (row) => formatDate(row.createdAt) },
                  { key: 'action', label: 'Action', render: (row) => <span className="u-mono">{row.action}</span> },
                  { key: 'actorRole', label: 'Actor role', render: (row) => row.actorRole ?? '—' },
                  { key: 'entityType', label: 'Entity', render: (row) => row.entityType ?? '—' },
                  {
                    key: 'entityId',
                    label: 'Record',
                    render: (row) => (
                      <span className="u-mono">{row.entityId ? String(row.entityId).slice(-6) : '—'}</span>
                    ),
                  },
                ]}
                rows={filteredAuditLogs}
              />
            )}
          </>
        ) : null}
      </Card>
        </>
      )}

      {actionError ? (
        <Alert tone="conflict" title="The administration action was rejected">
          {actionError}
        </Alert>
      ) : null}

      <AddStaffModal
        open={creating}
        technicians={technicians}
        onClose={() => setCreating(false)}
        onDone={reload}
      />

      <Modal
        open={Boolean(editing)}
        title="Edit staff account"
        micro={editing?.email ?? ''}
        onClose={() => setEditing(null)}
      >
        {editing ? (
          <form className="form-grid" onSubmit={saveEdit}>
            <label className="field-label" htmlFor="edit-name">
              Name
            </label>
            <input
              id="edit-name"
              className="field"
              value={editForm.name}
              onChange={(event) =>
                setEditForm((current) => ({ ...current, name: event.target.value }))
              }
              required
            />

            <label className="field-label" htmlFor="edit-role">
              Application role
            </label>
            <select
              id="edit-role"
              className="field"
              value={editForm.role}
              onChange={(event) =>
                setEditForm((current) => ({ ...current, role: event.target.value }))
              }
            >
              {Object.entries(ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>

            <label className="field-label" htmlFor="edit-status">
              Status
            </label>
            <select
              id="edit-status"
              className="field"
              value={editForm.status}
              onChange={(event) =>
                setEditForm((current) => ({ ...current, status: event.target.value }))
              }
            >
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>

            {editForm.role === 'technician' ? (
              <>
                <label className="field-label" htmlFor="edit-technician">
                  Linked technician record
                </label>
                <select
                  id="edit-technician"
                  className="field"
                  value={editForm.technicianId}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      technicianId: event.target.value,
                    }))
                  }
                >
                  <option value="">Not linked</option>
                  {technicians.map((technician) => (
                    <option key={technician.id} value={technician.id}>
                      {technician.code} · {technician.name}
                    </option>
                  ))}
                </select>
              </>
            ) : null}

            {editError ? <p className="form-error">{editError}</p> : null}

            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={editSaving}>
                {editSaving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(resetting)}
        title="Reset password"
        micro={resetting?.email ?? ''}
        onClose={() => setResetting(null)}
      >
        {resetting ? (
          <form className="form-grid" onSubmit={saveReset}>
            <label className="field-label" htmlFor="reset-password">
              New temporary password
            </label>
            <input
              id="reset-password"
              className="field"
              type="password"
              minLength={10}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />

            {resetError ? <p className="form-error">{resetError}</p> : null}

            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setResetting(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={resetSaving}>
                {resetSaving ? 'Saving…' : 'Reset password'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
