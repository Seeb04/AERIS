import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useViewerRole } from '../../shared/auth.jsx';
import { money } from '../../shared/format.js';
import { canManageFinance } from '../../shared/permissions.js';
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

const TONES = {
  draft: 'draft',
  unpaid: 'unpaid',
  partially_paid: 'partial',
  paid: 'paid',
  overdue: 'overdue',
};

const LABELS = {
  draft: 'Draft',
  unpaid: 'Unpaid',
  partially_paid: 'Partially paid',
  paid: 'Paid',
  overdue: 'Overdue',
};

const COUNTERS = ['draft', 'paid', 'unpaid', 'partially_paid', 'overdue'];

function formatDate(value) {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function moneyInput(minor) {
  return (minor / 100).toFixed(2);
}

const EMPTY_LINE = { lineType: 'labor', description: '', quantity: '1', rate: '' };

function NewInvoiceModal({ open, workOrders, onClose, onDone }) {
  const [workOrderId, setWorkOrderId] = useState('');
  const [lines, setLines] = useState([{ ...EMPTY_LINE }]);
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open || !workOrderId) {
      return undefined;
    }
    let active = true;
    api.finance.invoices
      .suggestions(workOrderId)
      .then((suggestions) => {
        if (!active || suggestions.length === 0) {
          return;
        }
        setLines(
          suggestions.map((line) => ({
            lineType: line.lineType,
            description: line.description,
            quantity: String(line.quantity),
            rate: (line.unitRateMinor / 100).toFixed(2),
          })),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, workOrderId]);

  const updateLine = (index, patch) => {
    setLines((current) =>
      current.map((line, position) => (position === index ? { ...line, ...patch } : line)),
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.finance.invoices.create({
        workOrderId,
        lines: lines.map((line) => ({
          lineType: line.lineType,
          description: line.description,
          quantity: Number(line.quantity),
          unitRateMinor: Math.round(Number(line.rate) * 100),
        })),
        ...(dueDate ? { dueDate: new Date(`${dueDate}T12:00:00`).toISOString() } : {}),
      });
      setWorkOrderId('');
      setLines([{ ...EMPTY_LINE }]);
      setDueDate('');
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  const preview = lines.reduce(
    (sum, line) => sum + Number(line.quantity || 0) * Number(line.rate || 0),
    0,
  );

  return (
    <Modal open={open} title="New invoice" micro="Finance" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field-label" htmlFor="invoice-work-order">
          Completed work order
        </label>
        <select
          id="invoice-work-order"
          className="field"
          value={workOrderId}
          onChange={(event) => setWorkOrderId(event.target.value)}
          required
        >
          <option value="">Select a work order</option>
          {workOrders.map((order) => (
            <option key={order.id} value={order.id}>
              {order.code} · {order.title}
            </option>
          ))}
        </select>

        <SectionHeader title="Lines" hint="Labor, parts and additional charges" />
        <div className="invoice-lines">
          {lines.map((line, index) => (
            <div className="invoice-line" key={index}>
              <select
                className="field"
                value={line.lineType}
                onChange={(event) => updateLine(index, { lineType: event.target.value })}
                aria-label={`Line ${index + 1} type`}
              >
                <option value="labor">Labor</option>
                <option value="parts">Parts</option>
                <option value="additional">Additional</option>
              </select>
              <input
                className="field"
                placeholder="Description"
                value={line.description}
                onChange={(event) => updateLine(index, { description: event.target.value })}
                aria-label={`Line ${index + 1} description`}
                required
              />
              <input
                className="field u-tabular"
                type="number"
                min="0.01"
                step="0.01"
                value={line.quantity}
                onChange={(event) => updateLine(index, { quantity: event.target.value })}
                aria-label={`Line ${index + 1} quantity`}
                required
              />
              <input
                className="field u-tabular"
                type="number"
                min="0"
                step="0.01"
                placeholder="Rate"
                value={line.rate}
                onChange={(event) => updateLine(index, { rate: event.target.value })}
                aria-label={`Line ${index + 1} rate`}
                required
              />
              <button
                type="button"
                className="line-remove"
                aria-label={`Remove line ${index + 1}`}
                disabled={lines.length === 1}
                onClick={() => setLines((current) => current.filter((_, i) => i !== index))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div className="invoice-tools">
          <button
            type="button"
            className="link-button"
            onClick={() => setLines((current) => [...current, { ...EMPTY_LINE }])}
          >
            Add line
          </button>
          <span className="u-tabular invoice-preview">Draft total {money(Math.round(preview * 100))}</span>
        </div>

        <label className="field-label" htmlFor="invoice-due">
          Due date
        </label>
        <input
          id="invoice-due"
          className="field"
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
        />

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save draft'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PaymentModal({ invoice, onClose, onDone }) {
  const [amount, setAmount] = useState(invoice ? moneyInput(invoice.outstandingMinor) : '0');
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!invoice) {
    return null;
  }

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.finance.invoices.pay(invoice.id, {
        amountMinor: Math.round(Number(amount) * 100),
        method,
        ...(reference ? { reference } : {}),
      });
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title="Record payment" micro={invoice.invoiceNumber} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <p className="modal-context">
          Outstanding {money(invoice.outstandingMinor, invoice.currency)}. This records a payment
          already received; it does not move money.
        </p>

        <label className="field-label" htmlFor="payment-amount">
          Amount (PKR)
        </label>
        <input
          id="payment-amount"
          className="field u-tabular"
          type="number"
          min="0.01"
          step="0.01"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
        />

        <label className="field-label" htmlFor="payment-method">
          Method
        </label>
        <select
          id="payment-method"
          className="field"
          value={method}
          onChange={(event) => setMethod(event.target.value)}
        >
          <option value="bank_transfer">Bank transfer</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="cheque">Cheque</option>
          <option value="other">Other</option>
        </select>

        <label className="field-label" htmlFor="payment-reference">
          Reference
        </label>
        <input
          id="payment-reference"
          className="field"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
        />

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Recording…' : 'Record payment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function InvoiceContent({ invoice, payments, onPay }) {
  const history = payments.filter(
    (payment) => String(payment.invoiceId?.id ?? payment.invoiceId) === String(invoice.id),
  );

  return (
    <div className="invoice-view">
      <div className="invoice-meta">
        <span className="u-mono">{invoice.workOrderId?.code}</span>
        <StatusTag tone={TONES[invoice.paymentStatus]}>{LABELS[invoice.paymentStatus]}</StatusTag>
        <span className="u-tabular">Due {formatDate(invoice.dueDate)}</span>
      </div>

      <DataTable
        columns={[
          { key: 'lineType', label: 'Type' },
          { key: 'description', label: 'Description' },
          { key: 'quantity', label: 'Qty', align: 'right' },
          { key: 'unitRateMinor', label: 'Rate', align: 'right', render: (row) => money(row.unitRateMinor, invoice.currency) },
          { key: 'lineTotalMinor', label: 'Total', align: 'right', render: (row) => money(row.lineTotalMinor, invoice.currency) },
        ]}
        rows={invoice.lines}
      />

      <div className="invoice-totals">
        <div><span>Total</span><strong className="u-tabular">{money(invoice.totalMinor, invoice.currency)}</strong></div>
        <div><span>Paid</span><span className="u-tabular">{money(invoice.paidMinor, invoice.currency)}</span></div>
        <div><span>Outstanding</span><span className="u-tabular">{money(invoice.outstandingMinor, invoice.currency)}</span></div>
      </div>

      <SectionHeader title="Payment history" />
      {history.length === 0 ? (
        <p className="loading-line">No payments recorded.</p>
      ) : (
        <div className="alert-list">
          {history.map((payment) => (
            <div className="payment-row" key={payment.id}>
              <span className="u-tabular">{money(payment.amountMinor, payment.currency)}</span>
              <span>{payment.method.replace('_', ' ')}</span>
              <span className="u-mono">{formatDate(payment.receivedAt)}</span>
              <span>{payment.reference ?? '—'}</span>
            </div>
          ))}
        </div>
      )}

      {onPay && invoice.status === 'issued' && invoice.outstandingMinor > 0 ? (
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={() => onPay(invoice)}>
            Record payment
          </button>
        </div>
      ) : null}
    </div>
  );
}

function InvoiceDetailView({ invoice, payments, onBack, onPay, onIssue, busy, canWrite }) {
  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        ← All invoices
      </button>
      <PageHeader
        breadcrumb={`Finance & Insights / Finance / ${invoice.invoiceNumber}`}
        title={invoice.invoiceNumber}
        context={`${invoice.clientId?.displayName ?? '—'} · ${invoice.workOrderId?.code ?? 'No work order'}`}
        actions={
          <>
            {canWrite && invoice.status === 'draft' ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || invoice.totalMinor === 0}
                onClick={() => onIssue(invoice)}
              >
                Issue invoice
              </button>
            ) : null}
            {invoice.status === 'issued' ? (
              <a className="btn btn-secondary" href={`/api/v1/invoices/${invoice.id}/pdf`}>
                Download PDF
              </a>
            ) : null}
          </>
        }
      />

      <Card>
        <InvoiceContent invoice={invoice} payments={payments} onPay={onPay} />
      </Card>
    </>
  );
}

export default function FinancePage() {
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const canWrite = canManageFinance(useViewerRole());
  const [tab, setTab] = useState('Invoices');
  const [filter, setFilter] = useState('All');
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);

  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.finance.invoices.list(),
        api.finance.payments.list(),
        api.workOrders.list({ status: 'completed' }),
      ]),
    [],
  );

  const invoices = data?.[0] ?? [];
  const payments = data?.[1] ?? [];
  const workOrders = data?.[2] ?? [];
  const selectedInvoice = invoiceId
    ? invoices.find((invoice) => String(invoice.id) === String(invoiceId))
    : null;

  const issued = invoices.filter((invoice) => invoice.status === 'issued');
  const outstandingTotal = issued.reduce((sum, invoice) => sum + invoice.outstandingMinor, 0);
  const counts = COUNTERS.reduce((accumulator, key) => {
    accumulator[key] = invoices.filter((invoice) => invoice.paymentStatus === key).length;
    return accumulator;
  }, {});

  const visible = useMemo(
    () => (filter === 'All' ? invoices : invoices.filter((invoice) => invoice.paymentStatus === filter)),
    [invoices, filter],
  );

  const issue = async (invoice) => {
    setBusyId(invoice.id);
    setActionError(null);
    try {
      await api.finance.invoices.issue(invoice.id);
      await reload();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page">
      {invoiceId ? (
        selectedInvoice ? (
          <InvoiceDetailView
            invoice={selectedInvoice}
            payments={payments}
            busy={busyId === selectedInvoice.id}
            canWrite={canWrite}
            onBack={() => navigate('/finance')}
            onPay={canWrite ? (invoice) => setPaying(invoice) : undefined}
            onIssue={issue}
          />
        ) : status === 'loading' ? (
          <BlockSkeleton lines={5} />
        ) : (
          <Alert tone="conflict" title="Invoice not found">
            This invoice is not available in the current register.
          </Alert>
        )
      ) : (
        <>
      <PageHeader
        breadcrumb="Finance & Insights / Finance"
        title="Finance"
        context="Issued invoices, recorded payments and outstanding balances"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              New invoice
            </button>
          ) : undefined
        }
      />

      {actionError ? (
        <Alert tone="conflict" title="The finance action was rejected">
          {actionError}
        </Alert>
      ) : null}

      <Card className="outstanding-card">
        <span className="outstanding-label u-micro">Total outstanding</span>
        <span className="outstanding-value u-tabular">{money(outstandingTotal)}</span>
        <span className="outstanding-hint">Issued invoices only; drafts are not receivables</span>
      </Card>

      <div className="counter-grid">
        {COUNTERS.map((key) => (
          <button
            key={key}
            type="button"
            className={`counter counter-${TONES[key]} ${filter === key ? 'is-active' : ''}`.trim()}
            onClick={() => setFilter(filter === key ? 'All' : key)}
          >
            <span className="counter-value u-tabular">
              {status === 'ready' ? counts[key] : '–'}
            </span>
            <span className="counter-label">{LABELS[key]}</span>
          </button>
        ))}
      </div>

      <Tabs items={['Invoices', 'Payments']} active={tab} onChange={setTab} />

      <Card>
        {status === 'loading' ? <TableSkeleton /> : null}

        {status === 'error' ? (
          <Alert
            tone="conflict"
            title="Could not load finance"
            action={
              <button type="button" className="link-button" onClick={reload}>
                Retry
              </button>
            }
          >
            {error?.message}
          </Alert>
        ) : null}

        {status === 'ready' && tab === 'Invoices' ? (
          visible.length === 0 ? (
            <EmptyState title="No invoices in this view">
              Create a draft from a completed work order.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'invoiceNumber',
                  label: 'Invoice',
                  render: (row) => (
                    <Link className="link-button u-mono" to={`/finance/invoices/${row.id}`}>
                      {row.invoiceNumber}
                    </Link>
                  ),
                },
                { key: 'client', label: 'Client', render: (row) => row.clientId?.displayName ?? '—' },
                {
                  key: 'workOrder',
                  label: 'Work order',
                  render: (row) => <span className="u-mono">{row.workOrderId?.code ?? '—'}</span>,
                },
                { key: 'dueDate', label: 'Due', render: (row) => formatDate(row.dueDate) },
                { key: 'totalMinor', label: 'Total', align: 'right', render: (row) => money(row.totalMinor, row.currency) },
                { key: 'outstandingMinor', label: 'Outstanding', align: 'right', render: (row) => money(row.outstandingMinor, row.currency) },
                {
                  key: 'paymentStatus',
                  label: 'Status',
                  render: (row) => (
                    <StatusTag tone={TONES[row.paymentStatus]}>{LABELS[row.paymentStatus]}</StatusTag>
                  ),
                },
                {
                  key: 'actions',
                  label: '',
                  align: 'right',
                  render: (row) => (
                    <span className="row-actions">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => navigate(`/finance/invoices/${row.id}`)}
                      >
                        View
                      </button>
                      {canWrite && row.status === 'draft' ? (
                        <button
                          type="button"
                          className="link-button"
                          disabled={busyId === row.id || row.totalMinor === 0}
                          onClick={() => issue(row)}
                        >
                          Issue
                        </button>
                      ) : null}
                      {row.status === 'issued' ? (
                        <a
                          className="link-button"
                          href={`/api/v1/invoices/${row.id}/pdf`}
                        >
                          PDF
                        </a>
                      ) : null}
                      {canWrite && row.status === 'issued' && row.outstandingMinor > 0 ? (
                        <button type="button" className="link-button" onClick={() => setPaying(row)}>
                          Payment
                        </button>
                      ) : null}
                    </span>
                  ),
                },
              ]}
              rows={visible}
            />
          )
        ) : null}

        {status === 'ready' && tab === 'Payments' ? (
          payments.length === 0 ? (
            <EmptyState title="No payments recorded">
              Record a payment from an issued invoice.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'invoice',
                  label: 'Invoice',
                  render: (row) => (
                    <Link
                      className="link-button u-mono"
                      to={`/finance/invoices/${row.invoiceId?.id ?? row.invoiceId}`}
                    >
                      {row.invoiceId?.invoiceNumber ?? '—'}
                    </Link>
                  ),
                },
                { key: 'amountMinor', label: 'Amount', align: 'right', render: (row) => money(row.amountMinor, row.currency) },
                { key: 'method', label: 'Method', render: (row) => row.method.replace('_', ' ') },
                { key: 'receivedAt', label: 'Received', render: (row) => formatDate(row.receivedAt) },
                { key: 'reference', label: 'Reference', render: (row) => row.reference ?? '—' },
              ]}
              rows={payments}
            />
          )
        ) : null}
      </Card>
        </>
      )}

      <NewInvoiceModal
        open={creating}
        workOrders={workOrders}
        onClose={() => setCreating(false)}
        onDone={reload}
      />
      <PaymentModal
        key={paying?.id ?? 'payment-none'}
        invoice={paying}
        onClose={() => setPaying(null)}
        onDone={reload}
      />
    </div>
  );
}
