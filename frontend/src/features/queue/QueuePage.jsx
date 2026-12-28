import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { money } from '../../shared/format.js';
import { formatDateTime as shortWhen } from '../../shared/time.js';
import { useResource } from '../../shared/useResource.js';
import { Alert, EmptyState, ListSkeleton, PageHeader } from '../../shared/ui.jsx';

const ACTIVE_WORK_ORDER_STATUSES = new Set(['open', 'scheduled', 'in_progress']);

export default function QueuePage() {
  const [selectedKey, setSelectedKey] = useState(null);
  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.schedules.list({ status: 'proposed' }),
        api.parts.list({ condition: 'low' }),
        api.parts.list({ condition: 'out' }),
        api.finance.invoices.list(),
        api.tasks.list({ status: 'pending,scheduled' }),
        api.schedules.list({ status: 'approved,proposed' }),
        api.workOrders.list(),
        api.finance.payments.list(),
      ]),
    [],
  );

  const proposed = data?.[0] ?? [];
  const lowParts = data?.[1] ?? [];
  const outParts = data?.[2] ?? [];
  const invoices = data?.[3] ?? [];
  const tasks = data?.[4] ?? [];
  const schedules = data?.[5] ?? [];
  const workOrders = data?.[6] ?? [];
  const payments = data?.[7] ?? [];

  const items = useMemo(() => {
    const entries = [];
    const workOrderById = new Map(workOrders.map((order) => [String(order.id), order]));

    for (const schedule of proposed) {
      entries.push({
        key: `approval-${schedule.id}`,
        group: 'Approvals waiting',
        icon: 'AP',
        tone: 'amber',
        badge: 'Approval',
        title: `Review schedule ${String(schedule.id).slice(-6).toUpperCase()}`,
        meta: `${schedule.kind === 'repair' ? 'A* repair' : schedule.kind === 'manual' ? 'Manual' : 'CSP'} · ${schedule.assignments?.length ?? 0} assigned · ${schedule.unscheduled?.length ?? 0} unscheduled`,
        action: 'Review',
        to: '/scheduling?tab=Proposals',
        fields: [
          ['Proposal', String(schedule.id)],
          ['Kind', schedule.kind ?? 'initial'],
          ['Assigned', String(schedule.assignments?.length ?? 0)],
          ['Unscheduled', String(schedule.unscheduled?.length ?? 0)],
          ['Runtime', `${schedule.metrics?.runtimeMs ?? 0} ms`],
          ['Created', shortWhen(schedule.createdAt)],
        ],
      });
    }

    const seenParts = new Set();
    for (const part of [...outParts, ...lowParts]) {
      if (seenParts.has(String(part.id))) {
        continue;
      }
      seenParts.add(String(part.id));
      const out = part.onHandQty <= 0;
      entries.push({
        key: `part-${part.id}`,
        group: 'Low stock parts',
        icon: 'IN',
        tone: out ? 'red' : 'blue',
        badge: out ? 'Out' : 'Low',
        title: `${out ? 'Out of stock' : 'Low stock'} · ${part.name}`,
        meta: `${part.sku} · ${part.onHandQty} on hand · reorder at ${part.reorderThreshold}`,
        action: 'Receive',
        to: '/inventory',
        fields: [
          ['SKU', part.sku],
          ['Part', part.name],
          ['On hand', String(part.onHandQty)],
          ['Reserved', String(part.reservedQty ?? 0)],
          ['Available', String(part.availableQty ?? 0)],
          ['Reorder at', String(part.reorderThreshold)],
          ['Purchase price', money(part.purchaseCostMinor)],
        ],
      });
    }

    for (const invoice of invoices.filter((row) => row.status === 'draft')) {
      entries.push({
        key: `invoice-${invoice.id}`,
        group: 'Invoices to issue',
        icon: 'INV',
        tone: 'green',
        badge: 'Billing',
        title: `Issue ${invoice.invoiceNumber} · ${invoice.clientId?.displayName ?? 'Client'}`,
        meta: `${invoice.workOrderId?.code ?? 'No work order'} · ${money(invoice.totalMinor, invoice.currency)} · draft`,
        action: 'Review',
        to: `/finance/invoices/${invoice.id}`,
        fields: [
          ['Invoice', invoice.invoiceNumber],
          ['Client', invoice.clientId?.displayName ?? '—'],
          ['Work order', invoice.workOrderId?.code ?? '—'],
          ['Total', money(invoice.totalMinor, invoice.currency)],
          ['Due', shortWhen(invoice.dueDate)],
          ['Status', invoice.status],
        ],
      });
    }

    const liveTaskIds = new Set();
    for (const schedule of schedules) {
      if (schedule.status !== 'approved') {
        continue;
      }
      for (const assignment of schedule.assignments ?? []) {
        if (assignment.status !== 'approved') {
          continue;
        }
        if (['completed', 'cancelled'].includes(assignment.taskId?.status)) {
          continue;
        }
        liveTaskIds.add(String(assignment.taskId?.id ?? assignment.taskId));
      }
    }
    const activeTasks = tasks.filter((task) => {
      const workOrder = workOrderById.get(String(task.workOrderId?.id ?? task.workOrderId));
      return !workOrder || ACTIVE_WORK_ORDER_STATUSES.has(workOrder.status);
    });
    for (const task of activeTasks.filter((row) => !liveTaskIds.has(String(row.id)))) {
      entries.push({
        key: `task-${task.id}`,
        group: 'Unscheduled tasks',
        icon: 'SC',
        tone: 'blue',
        badge: 'Unscheduled',
        title: `Schedule ${task.workOrderId?.code ?? 'WO'} / ${task.code}`,
        meta: `${task.title} · ${task.durationMinutes} min${task.bayRequired ? ' · bay required' : ''}`,
        action: 'Assign',
        to: `/scheduling?task=${task.id}&assign=1`,
        fields: [
          ['Work order', task.workOrderId?.code ?? '—'],
          ['Task', `${task.code} · ${task.title}`],
          ['Duration', `${task.durationMinutes} min`],
          [
            'Qualification slots',
            (task.qualificationRequirements ?? [])
              .map((item) => `${item.count} × ${item.qualification}`)
              .join(', ') || 'None specified',
          ],
          ['Bay required', task.bayRequired ? 'Yes' : 'No'],
        ],
      });
    }

    const completedOrders = workOrders.filter((order) => order.status === 'completed');
    const invoicedOrderIds = new Set(
      invoices.map((invoice) => String(invoice.workOrderId?.id ?? invoice.workOrderId)),
    );
    for (const order of completedOrders.filter(
      (row) => !invoicedOrderIds.has(String(row.id)),
    )) {
      entries.push({
        key: `order-${order.id}`,
        group: 'Work orders to invoice',
        icon: 'OK',
        tone: 'green',
        badge: 'Done',
        title: `${order.code} is complete and ready to invoice`,
        meta: `${order.title} · ${order.aircraftId?.registration ?? '—'} · ${order.clientId?.displayName ?? '—'}`,
        action: 'Invoice',
        to: '/finance',
        fields: [
          ['Work order', order.code],
          ['Title', order.title],
          ['Aircraft', order.aircraftId?.registration ?? '—'],
          ['Client', order.clientId?.displayName ?? '—'],
          ['Tasks', `${order.completedTaskCount ?? 0}/${order.taskCount ?? 0}`],
        ],
      });
    }

    const invoiceById = new Map(invoices.map((invoice) => [String(invoice.id), invoice]));
    const recentPayments = [...payments]
      .sort((left, right) => new Date(right.receivedAt) - new Date(left.receivedAt))
      .slice(0, 2);
    for (const payment of recentPayments) {
      const invoiceId = String(payment.invoiceId?.id ?? payment.invoiceId ?? '');
      const invoice = invoiceById.get(invoiceId) ?? null;
      const invoiceNumber =
        payment.invoiceId?.invoiceNumber ?? invoice?.invoiceNumber ?? 'Invoice';
      const paid = invoice?.paymentStatus === 'paid';
      const method = String(payment.method ?? '').replace('_', ' ');
      entries.push({
        key: `payment-${payment.id}`,
        group: 'Recent payments',
        icon: 'PY',
        tone: paid ? 'green' : 'blue',
        badge: paid ? 'Paid' : 'Partial',
        title: `${invoiceNumber} payment`,
        meta: `${money(payment.amountMinor, payment.currency)} · ${method} · ${shortWhen(payment.receivedAt)}`,
        action: 'Open finance',
        to: '/finance',
        fields: [
          ['Invoice', invoiceNumber],
          ['Amount', money(payment.amountMinor, payment.currency)],
          ['Invoice status', paid ? 'Paid' : 'Partial'],
          ['Method', method],
          ['Received', shortWhen(payment.receivedAt)],
          ['Reference', payment.reference ?? '—'],
        ],
      });
      if (invoice) {
        entries.push({
          key: `payment-invoice-${invoice.id}`,
          group: 'Recent payments',
          icon: 'INV',
          tone: paid ? 'green' : 'blue',
          badge: paid ? 'Paid' : 'Partial',
          title: `${invoice.invoiceNumber} · ${invoice.clientId?.displayName ?? 'Client'}`,
          meta: `${money(invoice.totalMinor, invoice.currency)} · ${invoice.status}`,
          action: 'Review',
          to: `/finance/invoices/${invoice.id}`,
          fields: [
            ['Invoice', invoice.invoiceNumber],
            ['Client', invoice.clientId?.displayName ?? '—'],
            ['Total', money(invoice.totalMinor, invoice.currency)],
            ['Payment status', paid ? 'Paid' : 'Partial'],
            ['Status', invoice.status],
          ],
        });
      }
    }

    return entries;
  }, [proposed, lowParts, outParts, invoices, tasks, schedules, workOrders, payments]);

  const groups = useMemo(() => {
    const order = [
      'Approvals waiting',
      'Low stock parts',
      'Invoices to issue',
      'Unscheduled tasks',
      'Work orders to invoice',
      'Recent payments',
    ];
    return order
      .map((label) => ({ label, items: items.filter((item) => item.group === label) }))
      .filter((group) => group.items.length > 0);
  }, [items]);

  const selected = items.find((item) => item.key === selectedKey) ?? items[0] ?? null;

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Maintenance / Queue"
        title="Queue"
        context="Everything that needs a person, grouped by what it needs"
        actions={
          <button type="button" className="btn btn-secondary" onClick={reload}>
            Refresh
          </button>
        }
      />

      {status === 'loading' ? <ListSkeleton rows={5} /> : null}

      {status === 'error' ? (
        <Alert
          tone="conflict"
          title="Could not load the queue"
          action={
            <button type="button" className="link-button" onClick={reload}>
              Retry
            </button>
          }
        >
          {error?.message}
        </Alert>
      ) : null}

      {status === 'ready' ? (
        groups.length === 0 ? (
          <EmptyState title="The queue is clear">
            Nothing needs approval, receiving, billing or scheduling right now.
          </EmptyState>
        ) : (
          <div className="queue-layout">
            <section className="ops-panel queue-list">
              {groups.map((group) => (
                <div className="queue-group" key={group.label}>
                  <div className="queue-group-head">
                    <span>{group.label}</span>
                    <b>{group.items.length}</b>
                  </div>
                  {group.items.map((item) => (
                    <div
                      className={`queue-item ${selected?.key === item.key ? 'is-selected' : ''}`.trim()}
                      key={item.key}
                    >
                      <button
                        type="button"
                        className="queue-item-select"
                        onClick={() => setSelectedKey(item.key)}
                      >
                        <span className={`ops-att-icon tone-${item.tone}`}>{item.icon}</span>
                        <span className="queue-item-main">
                          <strong>{item.title}</strong>
                          <span>{item.meta}</span>
                        </span>
                        <span className={`ops-sev tone-${item.tone}`}>{item.badge}</span>
                      </button>
                      <Link className="ops-att-action" to={item.to}>
                        {item.action}
                      </Link>
                    </div>
                  ))}
                </div>
              ))}
            </section>

            <aside className="ops-panel queue-context">
              {selected ? (
                <>
                  <div className="queue-context-head">
                    <span className="queue-context-kicker">{selected.group}</span>
                    <h3>{selected.title}</h3>
                    <p>{selected.meta}</p>
                  </div>
                  <dl className="queue-fields">
                    {selected.fields.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="queue-context-actions">
                    <Link className="btn btn-primary" to={selected.to}>
                      {selected.action}
                    </Link>
                  </div>
                </>
              ) : (
                <EmptyState title="Nothing selected" />
              )}
            </aside>
          </div>
        )
      ) : null}
    </div>
  );
}
