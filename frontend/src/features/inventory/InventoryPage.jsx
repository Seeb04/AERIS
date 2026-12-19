import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useViewerRole } from '../../shared/auth.jsx';
import { money } from '../../shared/format.js';
import { canManageInventory } from '../../shared/permissions.js';import { useResource } from '../../shared/useResource.js';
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
  sku: '',
  name: '',
  storageLocation: '',
  onHandQty: '0',
  reorderThreshold: '0',
  price: '0',
};

const MOVEMENT_TONES = {
  receipt: 'approved',
  issue: 'progress',
  reservation: 'proposed',
  release: 'requested',
  adjustment: 'requested',
};

const MOVEMENT_LABELS = {
  receipt: 'Receipt',
  issue: 'Issue',
  reservation: 'Reservation',
  release: 'Release',
  adjustment: 'Adjustment',
};

function conditionFor(part) {
  if (part.onHandQty <= 0) {
    return { label: 'Out of stock', tone: 'overdue' };
  }
  if (part.onHandQty <= part.reorderThreshold) {
    return { label: 'Low stock', tone: 'conflict' };
  }
  return { label: 'In stock', tone: 'approved' };
}

function formatWhen(value) {
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const SUPPLY_MARKUP_PERCENT = 15;

function supplyPriceMinor(purchaseCostMinor) {
  return Math.round((purchaseCostMinor ?? 0) * (1 + SUPPLY_MARKUP_PERCENT / 100));
}

function minorFromInput(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric * 100) : 0;
}

function movementUnitPriceMinor(row) {
  if (row.type === 'issue') {
    return row.unitPriceMinor ?? null;
  }
  if (row.type === 'receipt') {
    return row.unitCostMinor ?? null;
  }
  return null;
}

function movementTotalMinor(row) {
  if (row.type === 'issue') {
    return row.totalPriceMinor ?? null;
  }
  if (row.type === 'receipt') {
    return row.totalCostMinor ?? null;
  }
  return null;
}

function ReceiveModal({ part, onClose, onDone }) {
  const [quantity, setQuantity] = useState('1');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!part) {
    return null;
  }

  const quantityNumber = Math.max(0, Math.floor(Number(quantity) || 0));
  const unitPurchaseMinor = part.purchaseCostMinor ?? 0;
  const orderTotalMinor = unitPurchaseMinor * quantityNumber;
  const onHandAfter = (part.onHandQty ?? 0) + quantityNumber;

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.parts.receive(part.id, { quantity: Number(quantity) });
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title={`Receive ${part.name}`} micro={`${part.sku} · stock receipt`} onClose={onClose}>
      <p className="modal-context">
        Order quantity uses the purchase price stored on this part. The order total updates
        automatically as quantity changes.
      </p>
      <form className="form-grid" onSubmit={submit}>
        <label className="field-label" htmlFor="receipt-quantity">
          Quantity received
        </label>
        <input
          id="receipt-quantity"
          className="field u-tabular"
          type="number"
          min="1"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          required
        />

        <div className="price-summary" aria-live="polite">
          <div>
            <span className="summary-label">Unit purchase price</span>
            <span className="summary-value u-tabular">{money(unitPurchaseMinor)}</span>
          </div>
          <div>
            <span className="summary-label">Order total</span>
            <span className="summary-value u-tabular">{money(orderTotalMinor)}</span>
          </div>
          <div>
            <span className="summary-label">On hand after</span>
            <span className="summary-value u-tabular">{onHandAfter}</span>
          </div>
        </div>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Recording…' : 'Record receipt'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StockActionModal({ action, onClose, onDone }) {
  const maxQuantity = action
    ? action.mode === 'issue'
      ? Math.min(action.row.unresolvedQty, action.row.onHandQty)
      : Math.min(action.row.unresolvedQty, action.row.availableQty)
    : 1;
  const [quantity, setQuantity] = useState(String(Math.max(1, maxQuantity)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!action) {
    return null;
  }

  const { mode, row } = action;
  const isIssue = mode === 'issue';
  const quantityNumber = Math.max(0, Math.floor(Number(quantity) || 0));
  const unitPurchaseMinor = row.purchaseCostMinor ?? 0;
  const unitSupplyMinor = row.billingPriceMinor ?? supplyPriceMinor(unitPurchaseMinor);
  const supplyTotalMinor = unitSupplyMinor * quantityNumber;

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        partId: row.partId,
        quantity: Number(quantity),
        workOrderId: row.workOrderId,
        taskId: row.taskId,
      };
      if (isIssue) {
        await api.inventory.issue(payload);
      } else {
        await api.inventory.reserve(payload);
      }
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={isIssue ? 'Issue parts' : 'Reserve parts'}
      micro={`${row.workOrderCode} / ${row.taskCode} · ${row.sku}`}
      onClose={onClose}
    >
      <p className="modal-context">
        Required {row.requiredQty}, reserved {row.reservedQty}, issued {row.issuedQty}.
        Available stock {row.availableQty}.
      </p>
      <form className="form-grid" onSubmit={submit}>
        <label className="field-label" htmlFor="stock-quantity">
          Quantity
        </label>
        <input
          id="stock-quantity"
          className="field u-tabular"
          type="number"
          min="1"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          required
        />

        {isIssue ? (
          <div className="price-summary" aria-live="polite">
            <div>
              <span className="summary-label">Purchase cost</span>
              <span className="summary-value u-tabular">{money(unitPurchaseMinor)}</span>
            </div>
            <div>
              <span className="summary-label">Supply price (+{SUPPLY_MARKUP_PERCENT}%)</span>
              <span className="summary-value u-tabular">{money(unitSupplyMinor)}</span>
            </div>
            <div>
              <span className="summary-label">Work-order charge</span>
              <span className="summary-value u-tabular">{money(supplyTotalMinor)}</span>
            </div>
          </div>
        ) : (
          <p className="field-hint">
            Reserved parts are billed at supply price, {SUPPLY_MARKUP_PERCENT}% above the part's
            purchase price, once issued to the work order.
          </p>
        )}

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : isIssue ? 'Issue parts' : 'Reserve parts'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CreatePartModal({ open, onClose, onDone }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.parts.create({
        sku: form.sku,
        name: form.name,
        ...(form.storageLocation ? { storageLocation: form.storageLocation } : {}),
        onHandQty: Number(form.onHandQty),
        reorderThreshold: Number(form.reorderThreshold),
        purchaseCostMinor: minorFromInput(form.price),
      });
      setForm(EMPTY_FORM);
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="New catalog part" micro="Inventory" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field-label" htmlFor="part-sku">
          SKU
        </label>
        <input
          id="part-sku"
          className="field u-mono"
          value={form.sku}
          onChange={(event) => setForm({ ...form, sku: event.target.value })}
          required
        />

        <label className="field-label" htmlFor="part-name">
          Part name
        </label>
        <input
          id="part-name"
          className="field"
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
          required
        />

        <label className="field-label" htmlFor="part-location">
          Storage location
        </label>
        <input
          id="part-location"
          className="field"
          value={form.storageLocation}
          onChange={(event) => setForm({ ...form, storageLocation: event.target.value })}
        />

        <div className="form-row">
          <div>
            <label className="field-label" htmlFor="part-on-hand">
              On hand
            </label>
            <input
              id="part-on-hand"
              className="field u-tabular"
              type="number"
              min="0"
              value={form.onHandQty}
              onChange={(event) => setForm({ ...form, onHandQty: event.target.value })}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="part-reorder">
              Reorder threshold
            </label>
            <input
              id="part-reorder"
              className="field u-tabular"
              type="number"
              min="0"
              value={form.reorderThreshold}
              onChange={(event) => setForm({ ...form, reorderThreshold: event.target.value })}
            />
          </div>
        </div>

        <label className="field-label" htmlFor="part-price">
          Purchase price per unit (PKR)
        </label>
        <input
          id="part-price"
          className="field u-tabular"
          type="number"
          min="0"
          step="0.01"
          value={form.price}
          onChange={(event) => setForm({ ...form, price: event.target.value })}
        />

        <div className="price-summary" aria-live="polite">
          <div>
            <span className="summary-label">Purchase price</span>
            <span className="summary-value u-tabular">{money(minorFromInput(form.price))}</span>
          </div>
          <div>
            <span className="summary-label">Supply price (+{SUPPLY_MARKUP_PERCENT}%)</span>
            <span className="summary-value u-tabular">
              {money(supplyPriceMinor(minorFromInput(form.price)))}
            </span>
          </div>
        </div>
        <p className="field-hint">
          Enter the price once. Stock receipts reuse this purchase price and work orders are
          supplied at the automatic {SUPPLY_MARKUP_PERCENT}% markup.
        </p>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Add part'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function InventoryPage() {
  const role = useViewerRole();
  const canWrite = canManageInventory(role);
  const [tab, setTab] = useState('Parts Catalog');
  const [query, setQuery] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [conditionFilter, setConditionFilter] = useState('');
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState(null);
  const [action, setAction] = useState(null);
  const [editingPart, setEditingPart] = useState(null);
  const [partEdit, setPartEdit] = useState({
    name: '',
    storageLocation: '',
    reorderThreshold: '0',
    purchaseCost: '0',
  });
  const [partSaving, setPartSaving] = useState(false);
  const [selectedPart, setSelectedPart] = useState(null);
  const [partsPageSize, setPartsPageSize] = useState(200);

  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.parts.listPage({ limit: partsPageSize }),
        api.inventory.demand(),
        api.inventory.movements({ limit: 50 }),
      ]),
    [partsPageSize],
  );

  const partsPayload = data?.[0] ?? {};
  const parts = partsPayload.data ?? [];
  const partsTotal = partsPayload.meta?.total ?? parts.length;
  const demand = data?.[1] ?? [];
  const movements = data?.[2] ?? [];
  const needle = query.trim().toLowerCase();
  const modelTags = [...new Set(parts.flatMap((part) => part.modelTags ?? []))].sort();

  const filteredParts = useMemo(
    () =>
      parts.filter(
        (part) =>
          (!modelFilter || (part.modelTags ?? []).includes(modelFilter)) &&
          (!conditionFilter ||
            (conditionFilter === 'out'
              ? part.onHandQty <= 0
              : conditionFilter === 'low'
                ? part.onHandQty > 0 && part.onHandQty <= part.reorderThreshold
                : part.onHandQty > part.reorderThreshold)) &&
          [part.sku, part.name, part.storageLocation]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(needle),
      ),
    [parts, needle, modelFilter, conditionFilter],
  );

  const reservedUnits = parts.reduce((sum, part) => sum + (part.reservedQty ?? 0), 0);
  const lowStockCount = parts.filter(
    (part) => part.onHandQty <= part.reorderThreshold,
  ).length;
  const shortageCount = demand.filter((row) => row.shortage).length;

  const filteredDemand = useMemo(
    () =>
      demand.filter((row) =>
        [row.workOrderCode, row.taskCode, row.sku, row.partName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle),
      ),
    [demand, needle],
  );

  const savePartEdit = async (event) => {
    event.preventDefault();
    setPartSaving(true);
    try {
      await api.parts.update(editingPart.id, {
        name: partEdit.name,
        storageLocation: partEdit.storageLocation,
        reorderThreshold: Number(partEdit.reorderThreshold),
        purchaseCostMinor: minorFromInput(partEdit.purchaseCost),
      });
      setEditingPart(null);
      await reload();
    } finally {
      setPartSaving(false);
    }
  };

  if (selectedPart) {
    const partDemand = demand.filter(
      (row) =>
        String(row.partId?.id ?? row.partId) === String(selectedPart.id) ||
        (row.sku && row.sku === selectedPart.sku),
    );
    const partMovements = movements.filter(
      (row) => String(row.partId?.id ?? row.partId) === String(selectedPart.id),
    );
    const condition = conditionFor(selectedPart);

    const startEdit = () => {
      setEditingPart(selectedPart);
      setPartEdit({
        name: selectedPart.name,
        storageLocation: selectedPart.storageLocation ?? '',
        reorderThreshold: String(selectedPart.reorderThreshold ?? 0),
        purchaseCost: ((selectedPart.purchaseCostMinor ?? 0) / 100).toFixed(2),
      });
      setSelectedPart(null);
    };

    return (
      <div className="page">
        <button type="button" className="back-link" onClick={() => setSelectedPart(null)}>
          ← All parts
        </button>
        <PageHeader
          breadcrumb={`Management / Inventory / ${selectedPart.sku}`}
          title={selectedPart.name}
          context={`${selectedPart.sku} · ${selectedPart.storageLocation ?? 'No storage location'}`}
          actions={
            canWrite ? (
              <>
                <button type="button" className="btn btn-secondary" onClick={startEdit}>
                  Edit part
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setReceiving(selectedPart);
                    setSelectedPart(null);
                  }}
                >
                  Record receipt
                </button>
              </>
            ) : null
          }
        />

        <Card className="summary-strip">
          <div>
            <span className="summary-label">On hand</span>
            <span className="summary-value u-tabular">{selectedPart.onHandQty}</span>
          </div>
          <div>
            <span className="summary-label">Reserved</span>
            <span className="summary-value u-tabular">{selectedPart.reservedQty ?? 0}</span>
          </div>
          <div>
            <span className="summary-label">Available</span>
            <span className="summary-value u-tabular">{selectedPart.availableQty ?? 0}</span>
          </div>
          <div>
            <span className="summary-label">Purchase price</span>
            <span className="summary-value u-tabular">
              {money(selectedPart.purchaseCostMinor)}
            </span>
          </div>
          <div>
            <span className="summary-label">Supply price (+{SUPPLY_MARKUP_PERCENT}%)</span>
            <span className="summary-value u-tabular">
              {money(supplyPriceMinor(selectedPart.purchaseCostMinor))}
            </span>
          </div>
        </Card>

        <Card>
          <SectionHeader title="Part overview" hint="Catalog identifiers and stock rules" />
          <dl className="detail-list">
            <div>
              <dt>SKU</dt>
              <dd className="u-mono">{selectedPart.sku}</dd>
            </div>
            <div>
              <dt>Storage location</dt>
              <dd>{selectedPart.storageLocation ?? '—'}</dd>
            </div>
            <div>
              <dt>Reorder threshold</dt>
              <dd className="u-tabular">{selectedPart.reorderThreshold}</dd>
            </div>
            <div>
              <dt>Stock condition</dt>
              <dd>
                <StatusTag tone={condition.tone}>{condition.label}</StatusTag>
              </dd>
            </div>
          </dl>
        </Card>

        <Card>
          <SectionHeader
            title="Linked work-order demand"
            hint="Explicit task requirements from Maintenance"
          />
          {partDemand.length === 0 ? (
            <EmptyState title="No task demand recorded">
              Part requirements are added to tasks in Maintenance.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'workOrderCode',
                  label: 'Work order',
                  render: (row) => (
                    <Link
                      className="link-button u-mono"
                      to={`/work-orders/${row.workOrderId}`}
                    >
                      {row.workOrderCode}
                    </Link>
                  ),
                },
                {
                  key: 'taskCode',
                  label: 'Task',
                  render: (row) => (
                    <span className="cell-clip">
                      <span className="u-mono">{row.taskCode}</span> · {row.taskTitle}
                    </span>
                  ),
                },
                { key: 'requiredQty', label: 'Required', align: 'right' },
                { key: 'reservedQty', label: 'Reserved', align: 'right' },
                { key: 'issuedQty', label: 'Issued', align: 'right' },
                {
                  key: 'billingPriceMinor',
                  label: 'Supply price',
                  align: 'right',
                  render: (row) => money(row.billingPriceMinor),
                },
                { key: 'unresolvedQty', label: 'Unresolved', align: 'right' },
                {
                  key: 'shortage',
                  label: 'Demand',
                  render: (row) => (
                    <StatusTag tone={row.shortage ? 'conflict' : 'approved'}>
                      {row.shortage ? 'Shortage' : 'Covered'}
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
                              disabled={row.unresolvedQty === 0 || row.availableQty === 0}
                              onClick={() => {
                                setAction({ mode: 'reserve', row });
                                setSelectedPart(null);
                              }}
                            >
                              Reserve
                            </button>
                            <button
                              type="button"
                              className="link-button"
                              disabled={row.onHandQty === 0}
                              onClick={() => {
                                setAction({ mode: 'issue', row });
                                setSelectedPart(null);
                              }}
                            >
                              Issue
                            </button>
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={partDemand}
            />
          )}
        </Card>

        <Card>
          <SectionHeader title="Recent stock movements" hint="Receipts, reservations and issues" />
          {partMovements.length === 0 ? (
            <EmptyState title="No stock movements recorded">
              Receipts and issues appear here as staff record them.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'type',
                  label: 'Type',
                  render: (row) => (
                    <StatusTag tone={MOVEMENT_TONES[row.type] ?? 'requested'}>
                      {MOVEMENT_LABELS[row.type] ?? row.type}
                    </StatusTag>
                  ),
                },
                { key: 'quantity', label: 'Qty', align: 'right' },
                {
                  key: 'unitPrice',
                  label: 'Unit price',
                  align: 'right',
                  render: (row) => {
                    const value = movementUnitPriceMinor(row);
                    return value == null ? '—' : money(value);
                  },
                },
                {
                  key: 'totalValue',
                  label: 'Total value',
                  align: 'right',
                  render: (row) => {
                    const value = movementTotalMinor(row);
                    return value == null ? '—' : money(value);
                  },
                },
                { key: 'balanceAfter', label: 'On hand after', align: 'right' },
                {
                  key: 'reference',
                  label: 'Reference',
                  render: (row) =>
                    [row.workOrderId?.code, row.taskId?.code].filter(Boolean).join(' / ') || '—',
                },
                {
                  key: 'createdAt',
                  label: 'Recorded',
                  render: (row) => formatWhen(row.createdAt),
                },
              ]}
              rows={partMovements}
            />
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Management / Inventory"
        title="Inventory"
        context="On-hand, reserved and available stock with recorded movements"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              New part
            </button>
          ) : null
        }
      />

      <div className="toolbar">
        <input
          className="field search"
          placeholder="Search by SKU, part, location or work order"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          className="field model-filter"
          aria-label="Aircraft model"
          value={modelFilter}
          onChange={(event) => setModelFilter(event.target.value)}
        >
          <option value="">All aircraft models</option>
          {modelTags.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>
        <select
          className="field"
          aria-label="Stock condition"
          value={conditionFilter}
          onChange={(event) => setConditionFilter(event.target.value)}
        >
          <option value="">All stock</option>
          <option value="low">Low</option>
          <option value="out">Out</option>
          <option value="in">In stock</option>
        </select>
      </div>

      <Card className="summary-strip">
        <div>
          <span className="summary-label">Catalog items</span>
          <span className="summary-value u-tabular">
            {parts.length < partsTotal ? `${parts.length} of ${partsTotal}` : partsTotal}
          </span>
        </div>
        <div>
          <span className="summary-label">Reserved units</span>
          <span className="summary-value u-tabular">{reservedUnits}</span>
        </div>
        <div>
          <span className="summary-label">Low-stock alerts</span>
          <span className="summary-value u-tabular">{lowStockCount}</span>
        </div>
        <div>
          <span className="summary-label">Demand shortages</span>
          <span className="summary-value u-tabular">{shortageCount}</span>
        </div>
      </Card>

      <Tabs
        items={['Parts Catalog', 'Demand & Reservations', 'Stock Movements']}
        active={tab}
        onChange={setTab}
      />

      <Card>
        {status === 'loading' ? <p className="loading-line">Loading inventory…</p> : null}

        {status === 'error' ? (
          <Alert
            tone="conflict"
            title="Could not load inventory"
            action={
              <button type="button" className="link-button" onClick={reload}>
                Retry
              </button>
            }
          >
            {error?.message}
          </Alert>
        ) : null}

        {status === 'ready' && tab === 'Parts Catalog' ? (
          filteredParts.length === 0 ? (
            <EmptyState title="No parts recorded">
              Add a catalog part with its stock and reorder threshold.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                { key: 'sku', label: 'SKU', render: (row) => <span className="u-mono cell-nowrap">{row.sku}</span> },
                {
                  key: 'name',
                  label: 'Part',
                  render: (row) => (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setSelectedPart(row)}
                    >
                      {row.name}
                    </button>
                  ),
                },
                {
                  key: 'purchasePrice',
                  label: 'Purchase price',
                  align: 'right',
                  render: (row) => money(row.purchaseCostMinor),
                },
                {
                  key: 'supplyPrice',
                  label: `Supply price (+${SUPPLY_MARKUP_PERCENT}%)`,
                  align: 'right',
                  render: (row) => money(supplyPriceMinor(row.purchaseCostMinor)),
                },
                { key: 'onHandQty', label: 'On hand', align: 'right' },
                { key: 'availableQty', label: 'Available', align: 'right' },
                {
                  key: 'condition',
                  label: 'Condition',
                  render: (row) => {
                    const condition = conditionFor(row);
                    return <StatusTag tone={condition.tone}>{condition.label}</StatusTag>;
                  },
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
                                setEditingPart(row);
                                setPartEdit({
                                  name: row.name,
                                  storageLocation: row.storageLocation ?? '',
                                  reorderThreshold: String(row.reorderThreshold ?? 0),
                                  purchaseCost: ((row.purchaseCostMinor ?? 0) / 100).toFixed(2),
                                });
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => setReceiving(row)}
                            >
                              Receive
                            </button>
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={filteredParts}
            />
          )
        ) : null}

        {status === 'ready' && tab === 'Parts Catalog' && parts.length < partsTotal ? (
          <div className="load-more">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPartsPageSize((size) => size + 200)}
            >
              Load more parts ({partsTotal - parts.length} remaining)
            </button>
          </div>
        ) : null}

        {status === 'ready' && tab === 'Demand & Reservations' ? (
          filteredDemand.length === 0 ? (
            <EmptyState title="No task demand recorded">
              Part requirements are added to tasks in Maintenance.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'workOrderCode',
                  label: 'Work order',
                  render: (row) => (
                    <Link
                      className="link-button u-mono"
                      to={`/work-orders/${row.workOrderId}`}
                    >
                      {row.workOrderCode}
                    </Link>
                  ),
                },
                {
                  key: 'taskCode',
                  label: 'Task',
                  render: (row) => (
                    <span className="cell-clip">
                      <span className="u-mono">{row.taskCode}</span> · {row.taskTitle}
                    </span>
                  ),
                },
                {
                  key: 'part',
                  label: 'Part',
                  render: (row) => (
                    <span className="cell-clip">
                      {row.sku} · {row.partName}
                    </span>
                  ),
                },
                {
                  key: 'billingPriceMinor',
                  label: 'Supply price',
                  align: 'right',
                  render: (row) => money(row.billingPriceMinor),
                },
                {
                  key: 'demand',
                  label: 'Demand',
                  render: (row) => (
                    <span className="u-tabular cell-nowrap">
                      {row.requiredQty} req · {row.reservedQty} res · {row.issuedQty} iss
                    </span>
                  ),
                },
                {
                  key: 'unresolvedQty',
                  label: 'Unresolved',
                  render: (row) => (
                    <span className="demand-status">
                      <span className="u-tabular">{row.unresolvedQty}</span>
                      <StatusTag tone={row.shortage ? 'conflict' : 'approved'}>
                        {row.shortage ? 'Shortage' : 'Covered'}
                      </StatusTag>
                    </span>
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
                              disabled={row.unresolvedQty === 0 || row.availableQty === 0}
                              onClick={() => setAction({ mode: 'reserve', row })}
                            >
                              Reserve
                            </button>
                            <button
                              type="button"
                              className="link-button"
                              disabled={row.onHandQty === 0}
                              onClick={() => setAction({ mode: 'issue', row })}
                            >
                              Issue
                            </button>
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={filteredDemand}
            />
          )
        ) : null}

        {status === 'ready' && tab === 'Stock Movements' ? (
          movements.length === 0 ? (
            <EmptyState title="No stock movements recorded">
              Receipts, reservations and issues appear here as staff record them.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'type',
                  label: 'Type',
                  render: (row) => (
                    <StatusTag tone={MOVEMENT_TONES[row.type] ?? 'requested'}>
                      {MOVEMENT_LABELS[row.type] ?? row.type}
                    </StatusTag>
                  ),
                },
                {
                  key: 'part',
                  label: 'Part',
                  render: (row) => `${row.partId?.sku ?? '—'} · ${row.partId?.name ?? ''}`,
                },
                { key: 'quantity', label: 'Qty', align: 'right' },
                {
                  key: 'unitPrice',
                  label: 'Unit price',
                  align: 'right',
                  render: (row) => {
                    const value = movementUnitPriceMinor(row);
                    return value == null ? '—' : money(value);
                  },
                },
                {
                  key: 'totalValue',
                  label: 'Total value',
                  align: 'right',
                  render: (row) => {
                    const value = movementTotalMinor(row);
                    return value == null ? '—' : money(value);
                  },
                },
                { key: 'balanceAfter', label: 'On hand after', align: 'right' },
                {
                  key: 'reference',
                  label: 'Reference',
                  render: (row) =>
                    [row.workOrderId?.code, row.taskId?.code].filter(Boolean).join(' / ') || '—',
                },
                { key: 'createdAt', label: 'Recorded', render: (row) => formatWhen(row.createdAt) },
              ]}
              rows={movements}
            />
          )
        ) : null}
      </Card>

      <ReceiveModal
        key={receiving?.id ?? 'receive-none'}
        part={receiving}
        onClose={() => setReceiving(null)}
        onDone={reload}
      />
      <StockActionModal
        key={action ? `${action.mode}-${action.row.taskId}-${action.row.partId}` : 'action-none'}
        action={action}
        onClose={() => setAction(null)}
        onDone={reload}
      />
      <CreatePartModal open={creating} onClose={() => setCreating(false)} onDone={reload} />

      <Modal
        open={Boolean(editingPart)}
        title="Edit part"
        micro={editingPart?.sku ?? ''}
        onClose={() => setEditingPart(null)}
      >
        {editingPart ? (
          <form className="form-grid" onSubmit={savePartEdit}>
            <label className="field-label" htmlFor="edit-part-name">
              Part name
            </label>
            <input
              id="edit-part-name"
              className="field"
              value={partEdit.name}
              onChange={(event) =>
                setPartEdit((current) => ({ ...current, name: event.target.value }))
              }
              required
            />
            <label className="field-label" htmlFor="edit-part-location">
              Storage location
            </label>
            <input
              id="edit-part-location"
              className="field"
              value={partEdit.storageLocation}
              onChange={(event) =>
                setPartEdit((current) => ({ ...current, storageLocation: event.target.value }))
              }
            />
            <div className="form-row">
              <div>
                <label className="field-label" htmlFor="edit-part-reorder">
                  Reorder threshold
                </label>
                <input
                  id="edit-part-reorder"
                  className="field u-tabular"
                  type="number"
                  min="0"
                  value={partEdit.reorderThreshold}
                  onChange={(event) =>
                    setPartEdit((current) => ({
                      ...current,
                      reorderThreshold: event.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="edit-part-cost">
                  Purchase price (PKR)
                </label>
                <input
                  id="edit-part-cost"
                  className="field u-tabular"
                  type="number"
                  min="0"
                  step="0.01"
                  value={partEdit.purchaseCost}
                  onChange={(event) =>
                    setPartEdit((current) => ({ ...current, purchaseCost: event.target.value }))
                  }
                />
              </div>
            </div>
            <div className="price-summary" aria-live="polite">
              <div>
                <span className="summary-label">Purchase price</span>
                <span className="summary-value u-tabular">
                  {money(minorFromInput(partEdit.purchaseCost))}
                </span>
              </div>
              <div>
                <span className="summary-label">Supply price (+{SUPPLY_MARKUP_PERCENT}%)</span>
                <span className="summary-value u-tabular">
                  {money(supplyPriceMinor(minorFromInput(partEdit.purchaseCost)))}
                </span>
              </div>
            </div>
            <p className="field-hint">
              Updating the purchase price automatically updates the supply price and future
              stock receipts.
            </p>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditingPart(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={partSaving}>
                {partSaving ? 'Saving…' : 'Save part'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
