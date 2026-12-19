import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useViewerRole } from '../../shared/auth.jsx';
import { canManageRecords } from '../../shared/permissions.js';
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
  Tabs,
} from '../../shared/ui.jsx';

const EMPTY_FORM = {
  type: 'organization',
  displayName: '',
  organizationName: '',
  contactName: '',
  email: '',
  phone: '',
};

function ArchiveConfirmModal({ open, title, micro, message, busy, error, onClose, onConfirm }) {
  return (
    <Modal open={open} title={title} micro={micro} onClose={onClose}>
      <p className="modal-context">{message}</p>
      <p className="card-footnote">
        Archived records are hidden from new work but retained for historical work orders and
        invoices.
      </p>
      {error ? <p className="form-error">{error}</p> : null}
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
          {busy ? 'Archiving…' : 'Archive'}
        </button>
      </div>
    </Modal>
  );
}

export default function ClientsPage() {
  const role = useViewerRole();
  const canWrite = canManageRecords(role);
  const [tab, setTab] = useState('Clients');
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [creating, setCreating] = useState(false);
  const [creatingAircraft, setCreatingAircraft] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [aircraftForm, setAircraftForm] = useState({
    clientId: '',
    registration: '',
    manufacturer: '',
    model: '',
    serialNumber: '',
  });
  const [saving, setSaving] = useState(false);
  const [savingAircraft, setSavingAircraft] = useState(false);
  const [formError, setFormError] = useState(null);
  const [editingClient, setEditingClient] = useState(null);
  const [clientEdit, setClientEdit] = useState({ displayName: '', email: '', phone: '' });
  const [clientSaving, setClientSaving] = useState(false);
  const [editingAircraft, setEditingAircraft] = useState(null);
  const [aircraftEdit, setAircraftEdit] = useState({ registration: '', manufacturer: '', model: '' });
  const [aircraftSaving, setAircraftSaving] = useState(false);
  const [aircraftError, setAircraftError] = useState(null);
  const [selectedClient, setSelectedClient] = useState(null);
  const [selectedAircraft, setSelectedAircraft] = useState(null);
  const [archivingClient, setArchivingClient] = useState(null);
  const [archivingAircraft, setArchivingAircraft] = useState(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState(null);
  const [includeArchived, setIncludeArchived] = useState(false);

  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.clients.list(includeArchived ? { includeArchived: true } : undefined),
        api.aircraft.list(includeArchived ? { includeArchived: true } : undefined),
        api.workOrders.list(),
      ]),
    [includeArchived],
  );

  const clients = data?.[0] ?? [];
  const aircraft = data?.[1] ?? [];
  const workOrders = data?.[2] ?? [];
  const needle = query.trim().toLowerCase();
  const ongoingStatuses = ['open', 'scheduled', 'in_progress'];

  const filteredClients = useMemo(
    () =>
      clients
        .filter((client) => !typeFilter || client.type === typeFilter)
        .filter((client) =>
          [client.displayName, client.organizationName, client.email, client.phone]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(needle),
        ),
    [clients, needle, typeFilter],
  );

  const filteredAircraft = useMemo(
    () =>
      aircraft.filter((item) =>
        [item.registration, item.manufacturer, item.model, item.clientId?.displayName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle),
      ),
    [aircraft, needle],
  );

  const ordersForAircraft = (aircraftId) =>
    workOrders.filter(
      (order) =>
        String(order.aircraftId?.id ?? order.aircraftId) === String(aircraftId),
    );

  const ordersForClient = (clientId) =>
    workOrders.filter(
      (order) => String(order.clientId?.id ?? order.clientId) === String(clientId),
    );

  const maintenanceFor = (orders) => {
    if (orders.some((order) => order.status === 'in_progress')) {
      return { label: 'Under maintenance', tone: 'progress' };
    }
    if (orders.some((order) => ['open', 'scheduled'].includes(order.status))) {
      return { label: 'Maintenance pending', tone: 'proposed' };
    }
    return { label: 'No active maintenance', tone: 'approved' };
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await api.clients.create({
        type: form.type,
        displayName: form.displayName,
        ...(form.organizationName ? { organizationName: form.organizationName } : {}),
        ...(form.contactName ? { contactName: form.contactName } : {}),
        ...(form.email ? { email: form.email } : {}),
        ...(form.phone ? { phone: form.phone } : {}),
      });
      setCreating(false);
      setForm(EMPTY_FORM);
      await reload();
    } catch (failure) {
      setFormError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  const submitAircraft = async (event) => {    event.preventDefault();
    setSavingAircraft(true);
    setAircraftError(null);
    try {
      await api.aircraft.create({
        clientId: aircraftForm.clientId,
        registration: aircraftForm.registration,
        manufacturer: aircraftForm.manufacturer,
        model: aircraftForm.model,
        ...(aircraftForm.serialNumber ? { serialNumber: aircraftForm.serialNumber } : {}),
      });
      setAircraftForm({
        clientId: '',
        registration: '',
        manufacturer: '',
        model: '',
        serialNumber: '',
      });
      setCreatingAircraft(false);
      await reload();
    } catch (failure) {
      setAircraftError(failure.message);
    } finally {
      setSavingAircraft(false);
    }
  };

  const saveClientEdit = async (event) => {
    event.preventDefault();
    setClientSaving(true);
    try {
      await api.clients.update(editingClient.id, clientEdit);
      setEditingClient(null);
      await reload();
    } finally {
      setClientSaving(false);
    }
  };

  const saveAircraftEdit = async (event) => {
    event.preventDefault();
    setAircraftSaving(true);
    try {
      await api.aircraft.update(editingAircraft.id, aircraftEdit);
      setEditingAircraft(null);
      await reload();
    } finally {
      setAircraftSaving(false);
    }
  };

  const confirmArchiveClient = async () => {
    if (!archivingClient) {
      return;
    }
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      await api.clients.archive(archivingClient.id);
      if (selectedClient && String(selectedClient.id) === String(archivingClient.id)) {
        setSelectedClient(null);
      }
      setArchivingClient(null);
      await reload();
    } catch (failure) {
      setArchiveError(failure.message);
    } finally {
      setArchiveBusy(false);
    }
  };

  const confirmArchiveAircraft = async () => {
    if (!archivingAircraft) {
      return;
    }
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      await api.aircraft.archive(archivingAircraft.id);
      if (selectedAircraft && String(selectedAircraft.id) === String(archivingAircraft.id)) {
        setSelectedAircraft(null);
      }
      setArchivingAircraft(null);
      await reload();
    } catch (failure) {
      setArchiveError(failure.message);
    } finally {
      setArchiveBusy(false);
    }
  };

  if (selectedClient) {
    const linkedAircraft = aircraft.filter(
      (item) =>
        String(item.clientId?.id ?? item.clientId) === String(selectedClient.id),
    );
    const clientOrders = ordersForClient(selectedClient.id);
    return (
      <div className="page">
        <button type="button" className="back-link" onClick={() => setSelectedClient(null)}>
          ← All clients
        </button>
        <PageHeader
          breadcrumb={`Management / Clients & Aircraft / ${selectedClient.displayName}`}
          title={selectedClient.displayName}
          context={`${selectedClient.type === 'organization' ? 'Organization' : 'Individual'} · ${linkedAircraft.length} associated aircraft`}
          actions={
            canWrite ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setEditingClient(selectedClient);
                    setClientEdit({
                      displayName: selectedClient.displayName,
                      email: selectedClient.email ?? '',
                      phone: selectedClient.phone ?? '',
                    });
                  }}
                >
                  Edit client
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setArchiveError(null);
                    setArchivingClient(selectedClient);
                  }}
                >
                  Archive client
                </button>
              </>
            ) : null
          }
        />
        <Card>
          <SectionHeader title="Client overview" hint="Identity and contact details" />
          <dl className="detail-list">
            <div>
              <dt>Email</dt>
              <dd>{selectedClient.email ?? '—'}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{selectedClient.phone ?? '—'}</dd>
            </div>
            <div>
              <dt>Ongoing work orders</dt>
              <dd className="u-tabular">
                {clientOrders.filter((order) => ongoingStatuses.includes(order.status)).length}
              </dd>
            </div>
            <div>
              <dt>Organization</dt>
              <dd>{selectedClient.organizationName ?? '—'}</dd>
            </div>
          </dl>
        </Card>
        <Card>
          <SectionHeader
            title="Associated aircraft & maintenance"
            hint="Derived from recorded work orders"
          />
          {linkedAircraft.length === 0 ? (
            <EmptyState title="No aircraft registered">
              Register an aircraft against this client to begin maintenance work.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'registration',
                  label: 'Registration',
                  render: (row) => (
                    <button
                      type="button"
                      className="link-button u-mono"
                      onClick={() => {
                        setSelectedClient(null);
                        setSelectedAircraft(row);
                      }}
                    >
                      {row.registration}
                    </button>
                  ),
                },
                {
                  key: 'model',
                  label: 'Model',
                  render: (row) => `${row.manufacturer} ${row.model}`,
                },
                {
                  key: 'maintenance',
                  label: 'Maintenance',
                  render: (row) => {
                    const orders = ordersForAircraft(row.id);
                    const state = maintenanceFor(orders);
                    return <StatusTag tone={state.tone}>{state.label}</StatusTag>;
                  },
                },
                {
                  key: 'orders',
                  label: 'Work orders',
                  render: (row) => {
                    const open = ordersForAircraft(row.id).filter((order) =>
                      ongoingStatuses.includes(order.status),
                    );
                    if (open.length === 0) {
                      return '—';
                    }
                    return open.map((order, index) => (
                      <span key={order.id}>
                        {index > 0 ? ', ' : ''}
                        <Link className="link-button" to={`/work-orders/${order.id}`}>
                          {order.code}
                        </Link>
                      </span>
                    ));
                  },
                },
              ]}
              rows={linkedAircraft}
            />
          )}
        </Card>

        <Modal
          open={Boolean(editingClient)}
          title="Edit client"
          micro={editingClient?.displayName ?? ''}
          onClose={() => setEditingClient(null)}
        >
          {editingClient ? (
            <form className="form-grid" onSubmit={saveClientEdit}>
              <label className="field-label" htmlFor="detail-client-name">
                Display name
              </label>
              <input
                id="detail-client-name"
                className="field"
                value={clientEdit.displayName}
                onChange={(event) =>
                  setClientEdit((current) => ({
                    ...current,
                    displayName: event.target.value,
                  }))
                }
                required
              />
              <label className="field-label" htmlFor="detail-client-email">
                Email
              </label>
              <input
                id="detail-client-email"
                className="field"
                type="email"
                value={clientEdit.email}
                onChange={(event) =>
                  setClientEdit((current) => ({ ...current, email: event.target.value }))
                }
              />
              <label className="field-label" htmlFor="detail-client-phone">
                Phone
              </label>
              <input
                id="detail-client-phone"
                className="field"
                value={clientEdit.phone}
                onChange={(event) =>
                  setClientEdit((current) => ({ ...current, phone: event.target.value }))
                }
              />
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setEditingClient(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={clientSaving}>
                  {clientSaving ? 'Saving…' : 'Save client'}
                </button>
              </div>
            </form>
          ) : null}
        </Modal>

        <ArchiveConfirmModal
          open={Boolean(archivingClient)}
          title="Archive client"
          micro={archivingClient?.displayName ?? ''}
          message={`Archive ${archivingClient?.displayName ?? 'this client'}?`}
          busy={archiveBusy}
          error={archiveError}
          onClose={() => setArchivingClient(null)}
          onConfirm={confirmArchiveClient}
        />
      </div>
    );
  }

  if (selectedAircraft) {
    const aircraftOrders = ordersForAircraft(selectedAircraft.id);
    const state = maintenanceFor(aircraftOrders);
    const linkedClient = clients.find(
      (client) =>
        String(client.id) ===
        String(selectedAircraft.clientId?.id ?? selectedAircraft.clientId),
    );
    return (
      <div className="page">
        <button type="button" className="back-link" onClick={() => setSelectedAircraft(null)}>
          ← All aircraft
        </button>
        <PageHeader
          breadcrumb={`Management / Clients & Aircraft / ${selectedAircraft.registration}`}
          title={selectedAircraft.registration}
          context={`${selectedAircraft.manufacturer} ${selectedAircraft.model}`}
          actions={
            <>
              <StatusTag tone={state.tone}>{state.label}</StatusTag>
              {canWrite ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setArchiveError(null);
                    setArchivingAircraft(selectedAircraft);
                  }}
                >
                  Archive aircraft
                </button>
              ) : null}
            </>
          }
        />
        <Card>
          <SectionHeader title="Aircraft overview" hint="Identity and current operator" />
          <dl className="detail-list">
            <div>
              <dt>Registration</dt>
              <dd className="u-mono">{selectedAircraft.registration}</dd>
            </div>
            <div>
              <dt>Model</dt>
              <dd>{`${selectedAircraft.manufacturer} ${selectedAircraft.model}`}</dd>
            </div>
            <div>
              <dt>Associated client</dt>
              <dd>
                {linkedClient ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      setSelectedAircraft(null);
                      setSelectedClient(linkedClient);
                    }}
                  >
                    {linkedClient.displayName}
                  </button>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt>Ongoing work orders</dt>
              <dd className="u-tabular">
                {
                  aircraftOrders.filter((order) => ongoingStatuses.includes(order.status))
                    .length
                }
              </dd>
            </div>
          </dl>
        </Card>
        <Card>
          <SectionHeader
            title="Current maintenance work"
            hint="Read-only summary; full detail lives in Work Orders"
          />
          {aircraftOrders.length === 0 ? (
            <EmptyState title="No current maintenance work orders">
              This aircraft has no recorded maintenance work.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'code',
                  label: 'Work order',
                  render: (row) => <span className="u-mono">{row.code}</span>,
                },
                { key: 'title', label: 'Summary' },
                {
                  key: 'status',
                  label: 'Status',
                  render: (row) => (
                    <StatusTag tone={row.status === 'in_progress' ? 'progress' : 'proposed'}>
                      {row.status.replaceAll('_', ' ')}
                    </StatusTag>
                  ),
                },
                {
                  key: 'tasks',
                  label: 'Tasks',
                  align: 'right',
                  render: (row) => `${row.completedTaskCount}/${row.taskCount}`,
                },
                {
                  key: 'open',
                  label: '',
                  align: 'right',
                  render: (row) => (
                    <Link className="link-button" to={`/work-orders/${row.id}`}>
                      View work order
                    </Link>
                  ),
                },
              ]}
              rows={aircraftOrders}
            />
          )}
        </Card>

        <ArchiveConfirmModal
          open={Boolean(archivingAircraft)}
          title="Archive aircraft"
          micro={archivingAircraft?.registration ?? ''}
          message={`Archive ${archivingAircraft?.registration ?? 'this aircraft'}?`}
          busy={archiveBusy}
          error={archiveError}
          onClose={() => setArchivingAircraft(null)}
          onConfirm={confirmArchiveAircraft}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Management / Clients & Aircraft"
        title="Clients & aircraft"
        context="Organization and individual customers with their registered aircraft"
        actions={
          canWrite ? (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={clients.length === 0}
                onClick={() => setCreatingAircraft(true)}
              >
                Register aircraft
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                Register client
              </button>
            </>
          ) : null
        }
      />

      <div className="toolbar">
        <input
          className="field search"
          placeholder="Search clients or aircraft"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          className="field"
          aria-label="Client type"
          value={typeFilter}
          onChange={(event) => setTypeFilter(event.target.value)}
        >
          <option value="">All client types</option>
          <option value="organization">Organization</option>
          <option value="individual">Individual</option>
        </select>
        <label className="checkbox-row archived-toggle">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(event) => setIncludeArchived(event.target.checked)}
          />
          Show archived
        </label>
      </div>

      <Tabs items={['Clients', 'Aircraft']} active={tab} onChange={setTab} />

      <Card>
        {status === 'loading' ? <p className="loading-line">Loading records…</p> : null}

        {status === 'error' ? (
          <Alert tone="conflict" title="Could not load records" action={<button type="button" className="link-button" onClick={reload}>Retry</button>}>
            {error?.message}
          </Alert>
        ) : null}

        {status === 'ready' && tab === 'Clients' ? (
          filteredClients.length === 0 ? (
            <EmptyState title="No clients recorded">
              Register the first organization or individual customer to begin.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'displayName',
                  label: 'Client',
                  render: (row) => (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setSelectedClient(row)}
                    >
                      {row.displayName}
                    </button>
                  ),
                },
                {
                  key: 'aircraftCount',
                  label: 'Aircraft',
                  align: 'right',
                  render: (row) =>
                    aircraft.filter(
                      (item) =>
                        String(item.clientId?.id ?? item.clientId) === String(row.id),
                    ).length,
                },
                {
                  key: 'type',
                  label: 'Type',
                  render: (row) =>
                    row.type === 'organization' ? 'Organization' : 'Individual',
                },
                { key: 'contactName', label: 'Contact', render: (row) => row.contactName ?? '—' },
                { key: 'email', label: 'Email', render: (row) => row.email ?? '—' },
                {
                  key: 'ongoing',
                  label: 'Ongoing work',
                  render: (row) => {
                    const orders = workOrders.filter(
                      (order) =>
                        String(order.clientId?.id ?? order.clientId) === String(row.id) &&
                        ongoingStatuses.includes(order.status),
                    );
                    if (!orders.length) {
                      return '—';
                    }
                    return (
                      <span>
                        <Link
                          className="link-button u-mono"
                          to={`/work-orders/${orders[0].id}`}
                        >
                          {orders[0].code}
                        </Link>
                        {orders.length > 1 ? ` +${orders.length - 1}` : ''}
                      </span>
                    );
                  },
                },
                {
                  key: 'status',
                  label: 'Status',
                  render: (row) => (
                    <StatusTag tone={row.isArchived ? 'draft' : 'approved'}>
                      {row.isArchived ? 'Archived' : 'Active'}
                    </StatusTag>
                  ),
                },
                ...(canWrite
                  ? [
                      {
                        key: 'actions',
                        label: '',
                        align: 'right',
                        render: (row) => (
                          <span className="row-actions">
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => {
                                setEditingClient(row);
                                setClientEdit({
                                  displayName: row.displayName,
                                  email: row.email ?? '',
                                  phone: row.phone ?? '',
                                });
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => {
                                setArchiveError(null);
                                setArchivingClient(row);
                              }}
                            >
                              Archive
                            </button>
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={filteredClients}
            />
          )
        ) : null}

        {status === 'ready' && tab === 'Aircraft' ? (
          filteredAircraft.length === 0 ? (
            <EmptyState title="No aircraft recorded">
              Aircraft are registered against a client record.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'registration',
                  label: 'Registration',
                  render: (row) => (
                    <button
                      type="button"
                      className="link-button u-mono"
                      onClick={() => {
                        setSelectedClient(null);
                        setSelectedAircraft(row);
                      }}
                    >
                      {row.registration}
                    </button>
                  ),
                },
                {
                  key: 'model',
                  label: 'Model',
                  render: (row) => `${row.manufacturer} ${row.model}`,
                },
                {
                  key: 'client',
                  label: 'Client',
                  render: (row) => row.clientId?.displayName ?? '—',
                },
                {
                  key: 'serial',
                  label: 'Serial',
                  render: (row) => row.serialNumber ?? '—',
                },
                {
                  key: 'activity',
                  label: 'Maintenance activity',
                  render: (row) => {
                    const orders = workOrders.filter(
                      (order) =>
                        String(order.aircraftId?.id ?? order.aircraftId) === String(row.id) &&
                        ongoingStatuses.includes(order.status),
                    );
                    if (orders.some((order) => order.status === 'in_progress')) {
                      return <StatusTag tone="progress">In progress</StatusTag>;
                    }
                    if (orders.some((order) => order.status === 'scheduled')) {
                      return <StatusTag tone="proposed">Scheduled</StatusTag>;
                    }
                    if (orders.some((order) => order.status === 'open')) {
                      return <StatusTag tone="requested">Open work</StatusTag>;
                    }
                    return <StatusTag tone="approved">Available</StatusTag>;
                  },
                },
                {
                  key: 'status',
                  label: 'Status',
                  render: (row) => (
                    <StatusTag tone={row.isArchived ? 'draft' : 'approved'}>
                      {row.isArchived ? 'Archived' : 'Active'}
                    </StatusTag>
                  ),
                },
                ...(canWrite
                  ? [
                      {
                        key: 'actions',
                        label: '',
                        align: 'right',
                        render: (row) => (
                          <span className="row-actions">
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => {
                                setEditingAircraft(row);
                                setAircraftEdit({
                                  registration: row.registration,
                                  manufacturer: row.manufacturer,
                                  model: row.model,
                                });
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => {
                                setArchiveError(null);
                                setArchivingAircraft(row);
                              }}
                            >
                              Archive
                            </button>
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={filteredAircraft}
            />
          )
        ) : null}
      </Card>

      <Modal
        open={creating}
        title="Register client"
        micro="Master records"
        onClose={() => setCreating(false)}
      >
        <form className="form-grid" onSubmit={submit}>
          <label className="field-label" htmlFor="client-type">
            Type
          </label>
          <select
            id="client-type"
            className="field"
            value={form.type}
            onChange={(event) => setForm({ ...form, type: event.target.value })}
          >
            <option value="organization">Organization</option>
            <option value="individual">Individual</option>
          </select>

          <label className="field-label" htmlFor="client-name">
            Display name
          </label>
          <input
            id="client-name"
            className="field"
            value={form.displayName}
            onChange={(event) => setForm({ ...form, displayName: event.target.value })}
            required
          />

          {form.type === 'organization' ? (
            <>
              <label className="field-label" htmlFor="client-org">
                Organization name
              </label>
              <input
                id="client-org"
                className="field"
                value={form.organizationName}
                onChange={(event) => setForm({ ...form, organizationName: event.target.value })}
              />
            </>
          ) : null}

          <label className="field-label" htmlFor="client-contact">
            Contact name
          </label>
          <input
            id="client-contact"
            className="field"
            value={form.contactName}
            onChange={(event) => setForm({ ...form, contactName: event.target.value })}
          />

          <label className="field-label" htmlFor="client-email">
            Email
          </label>
          <input
            id="client-email"
            className="field"
            type="email"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />

          <label className="field-label" htmlFor="client-phone">
            Phone
          </label>
          <input
            id="client-phone"
            className="field"
            value={form.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
          />

          {formError ? <p className="form-error">{formError}</p> : null}

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Register client'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={creatingAircraft}
        title="Register aircraft"
        micro="Master records"
        onClose={() => setCreatingAircraft(false)}
      >
        <form className="form-grid" onSubmit={submitAircraft}>
          <label className="field-label" htmlFor="aircraft-client">
            Client
          </label>
          <select
            id="aircraft-client"
            className="field"
            value={aircraftForm.clientId}
            onChange={(event) =>
              setAircraftForm({ ...aircraftForm, clientId: event.target.value })
            }
            required
          >
            <option value="">Select a client</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.displayName}
              </option>
            ))}
          </select>

          <label className="field-label" htmlFor="aircraft-registration">
            Registration
          </label>
          <input
            id="aircraft-registration"
            className="field u-mono"
            placeholder="PK-ABC"
            value={aircraftForm.registration}
            onChange={(event) =>
              setAircraftForm({ ...aircraftForm, registration: event.target.value })
            }
            required
          />

          <label className="field-label" htmlFor="aircraft-manufacturer">
            Manufacturer
          </label>
          <input
            id="aircraft-manufacturer"
            className="field"
            value={aircraftForm.manufacturer}
            onChange={(event) =>
              setAircraftForm({ ...aircraftForm, manufacturer: event.target.value })
            }
            required
          />

          <label className="field-label" htmlFor="aircraft-model">
            Model
          </label>
          <input
            id="aircraft-model"
            className="field"
            value={aircraftForm.model}
            onChange={(event) => setAircraftForm({ ...aircraftForm, model: event.target.value })}
            required
          />

          <label className="field-label" htmlFor="aircraft-serial">
            Serial number
          </label>
          <input
            id="aircraft-serial"
            className="field"
            value={aircraftForm.serialNumber}
            onChange={(event) =>
              setAircraftForm({ ...aircraftForm, serialNumber: event.target.value })
            }
          />

          {aircraftError ? <p className="form-error">{aircraftError}</p> : null}

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setCreatingAircraft(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={savingAircraft}>
              {savingAircraft ? 'Saving…' : 'Register aircraft'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingClient)}
        title="Edit client"
        micro={editingClient?.displayName ?? ''}
        onClose={() => setEditingClient(null)}
      >
        {editingClient ? (
          <form className="form-grid" onSubmit={saveClientEdit}>
            <label className="field-label" htmlFor="edit-client-name">
              Display name
            </label>
            <input
              id="edit-client-name"
              className="field"
              value={clientEdit.displayName}
              onChange={(event) =>
                setClientEdit((current) => ({ ...current, displayName: event.target.value }))
              }
              required
            />
            <label className="field-label" htmlFor="edit-client-email">
              Email
            </label>
            <input
              id="edit-client-email"
              className="field"
              type="email"
              value={clientEdit.email}
              onChange={(event) =>
                setClientEdit((current) => ({ ...current, email: event.target.value }))
              }
            />
            <label className="field-label" htmlFor="edit-client-phone">
              Phone
            </label>
            <input
              id="edit-client-phone"
              className="field"
              value={clientEdit.phone}
              onChange={(event) =>
                setClientEdit((current) => ({ ...current, phone: event.target.value }))
              }
            />
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditingClient(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={clientSaving}>
                {clientSaving ? 'Saving…' : 'Save client'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(editingAircraft)}
        title="Edit aircraft"
        micro={editingAircraft?.registration ?? ''}
        onClose={() => setEditingAircraft(null)}
      >
        {editingAircraft ? (
          <form className="form-grid" onSubmit={saveAircraftEdit}>
            <label className="field-label" htmlFor="edit-aircraft-registration">
              Registration
            </label>
            <input
              id="edit-aircraft-registration"
              className="field u-mono"
              value={aircraftEdit.registration}
              onChange={(event) =>
                setAircraftEdit((current) => ({ ...current, registration: event.target.value }))
              }
              required
            />
            <label className="field-label" htmlFor="edit-aircraft-manufacturer">
              Manufacturer
            </label>
            <input
              id="edit-aircraft-manufacturer"
              className="field"
              value={aircraftEdit.manufacturer}
              onChange={(event) =>
                setAircraftEdit((current) => ({ ...current, manufacturer: event.target.value }))
              }
              required
            />
            <label className="field-label" htmlFor="edit-aircraft-model">
              Model
            </label>
            <input
              id="edit-aircraft-model"
              className="field"
              value={aircraftEdit.model}
              onChange={(event) =>
                setAircraftEdit((current) => ({ ...current, model: event.target.value }))
              }
              required
            />
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditingAircraft(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={aircraftSaving}>
                {aircraftSaving ? 'Saving…' : 'Save aircraft'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <ArchiveConfirmModal
        open={Boolean(archivingClient)}
        title="Archive client"
        micro={archivingClient?.displayName ?? ''}
        message={`Archive ${archivingClient?.displayName ?? 'this client'}?`}
        busy={archiveBusy}
        error={archiveError}
        onClose={() => setArchivingClient(null)}
        onConfirm={confirmArchiveClient}
      />
      <ArchiveConfirmModal
        open={Boolean(archivingAircraft)}
        title="Archive aircraft"
        micro={archivingAircraft?.registration ?? ''}
        message={`Archive ${archivingAircraft?.registration ?? 'this aircraft'}?`}
        busy={archiveBusy}
        error={archiveError}
        onClose={() => setArchivingAircraft(null)}
        onConfirm={confirmArchiveAircraft}
      />
    </div>
  );
}
