import { useId, useState } from 'react';

import {
  FACILITY_WORKING_HOURS_LABEL,
  fitsFacilityWorkingHours,
  fromFacilityInput,
  toFacilityInput,
} from '../../shared/time.js';

export function emptyTaskForm(task = null) {
  if (!task) {
    return {
      title: '',
      description: '',
      durationMinutes: 60,
      windowStart: '',
      windowEnd: '',
      bayRequired: false,
      qualifications: [{ qualification: '', count: 1 }],
      parts: [],
    };
  }
  return {
    title: task.title ?? '',
    description: task.description ?? '',
    durationMinutes: task.durationMinutes ?? 60,
    windowStart: task.windowStart ? toFacilityInput(task.windowStart) : '',
    windowEnd: task.windowEnd ? toFacilityInput(task.windowEnd) : '',
    bayRequired: Boolean(task.bayRequired),
    qualifications:
      (task.qualificationRequirements ?? []).length > 0
        ? task.qualificationRequirements.map((item) => ({
            qualification: item.qualification,
            count: item.count,
          }))
        : [{ qualification: '', count: 1 }],
    parts: (task.parts ?? [])
      .filter((item) => item.partId)
      .map((item) => ({
        partId: String(item.partId?.id ?? item.partId?._id ?? item.partId ?? ''),
        quantity: item.requiredQty ?? item.quantity ?? 1,
      })),
  };
}

export function parseTaskForm(form) {
  const errors = [];
  const title = String(form.title ?? '').trim();
  if (title.length < 2) {
    errors.push('Title must be at least 2 characters.');
  }
  const durationMinutes = Number(form.durationMinutes);
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1) {
    errors.push('Duration must be a whole number of at least 1 minute.');
  }

  const startRaw = form.windowStart || '';
  const endRaw = form.windowEnd || '';
  let windowStart = null;
  let windowEnd = null;
  if (Boolean(startRaw) !== Boolean(endRaw)) {
    errors.push('Set both window start and window end, or clear both.');
  } else if (startRaw && endRaw) {
    windowStart = fromFacilityInput(startRaw);
    windowEnd = fromFacilityInput(endRaw);
    if (!windowStart || !windowEnd) {
      errors.push('The requested window is not a valid date and time.');
      windowStart = null;
      windowEnd = null;
    } else if (new Date(windowEnd) <= new Date(windowStart)) {
      errors.push('The window end must be after the window start.');
    } else if (
      Number.isInteger(durationMinutes) &&
      durationMinutes > 0 &&
      new Date(windowEnd) - new Date(windowStart) < durationMinutes * 60000
    ) {
      errors.push(`The window must be at least ${durationMinutes} minutes long.`);
    } else if (
      !fitsFacilityWorkingHours(
        windowStart,
        windowEnd,
        Number.isInteger(durationMinutes) && durationMinutes > 0 ? durationMinutes : 1,
      )
    ) {
      errors.push(`The window must fit within working hours (${FACILITY_WORKING_HOURS_LABEL}).`);
    }
  }

  const qualificationRequirements = [];
  const seenQualifications = new Set();
  let totalQualificationSlots = 0;
  const qRows = form.qualifications ?? [];
  if (qRows.length === 0) {
    errors.push('Add at least one qualification slot.');
  }
  for (const row of qRows) {
    const qualification = String(row.qualification ?? '').trim();
    const count = Number(row.count);
    if (!qualification) {
      errors.push('Every qualification slot needs a qualification.');
    } else if (seenQualifications.has(qualification)) {
      errors.push('List each qualification once.');
    } else {
      seenQualifications.add(qualification);
    }
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      errors.push('Qualification counts must be whole numbers from 1 to 20.');
    } else {
      totalQualificationSlots += count;
    }
    if (qualification && Number.isInteger(count) && count >= 1 && count <= 20) {
      qualificationRequirements.push({ qualification, count });
    }
  }
  if (totalQualificationSlots > 20) {
    errors.push('Total qualification slots cannot exceed 20.');
  }

  const parts = [];
  const seenPartIds = new Set();
  for (const row of form.parts ?? []) {
    const quantity = Number(row.quantity);
    if (!row.partId) {
      errors.push('Choose a part for every parts row, or remove the row.');
    } else if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      errors.push('Part quantities must be whole numbers from 1 to 50.');
    } else if (seenPartIds.has(row.partId)) {
      errors.push('Each part can be listed only once.');
    } else {
      seenPartIds.add(row.partId);
      parts.push({ partId: row.partId, requiredQty: quantity });
    }
  }

  return {
    payload: {
      title,
      description: String(form.description ?? '').trim(),
      durationMinutes,
      windowStart,
      windowEnd,
      bayRequired: Boolean(form.bayRequired),
      qualificationRequirements,
      parts,
    },
    errors,
  };
}

const PART_QUANTITY_MAX = 50;

export function partReorderInfo(part, requestedQty) {
  const onHand = Number(part?.onHandQty) || 0;
  const reserved = Number(part?.reservedQty) || 0;
  const available =
    part?.availableQty != null ? Number(part.availableQty) : Math.max(0, onHand - reserved);
  const threshold = Number(part?.reorderThreshold) || 0;
  const requested = Number.isFinite(requestedQty) ? requestedQty : 0;
  const shortfall = Math.max(0, requested - available);
  const reorderQty = shortfall > 0 ? shortfall + threshold : 0;
  return { onHand, reserved, available, threshold, shortfall, reorderQty };
}

function PartStockNote({ part, requestedQty }) {
  const info = partReorderInfo(part, requestedQty);
  return (
    <div className={`part-stock ${info.shortfall > 0 ? 'is-short' : ''}`.trim()}>
      <span>
        In stock: <strong>{info.onHand}</strong>
        {info.reserved > 0 ? ` · ${info.available} available (${info.reserved} reserved)` : ''}
      </span>
      {info.shortfall > 0 ? (
        <span className="part-reorder">
          Needs reorder for <strong>{info.reorderQty}</strong> units ({info.shortfall} short +{' '}
          {info.threshold} reorder threshold)
        </span>
      ) : null}
    </div>
  );
}

export default function TaskFormFields({
  form,
  onChange,
  qualifications = [],
  parts = [],
  lockedFields = [],
  lockNote = '',
  titleLabel = 'Title',
  qualificationsFailed = false,
}) {
  const prefix = useId();
  const [customRows, setCustomRows] = useState(() => new Set());
  const locked = (field) => lockedFields.includes(field);
  const reference = qualifications ?? [];
  const partOptions = parts ?? [];

  const update = (patch) => onChange({ ...form, ...patch });

  const setQualificationRow = (index, patch) => {
    update({
      qualifications: form.qualifications.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    });
  };

  const setPartRow = (index, patch) => {
    update({
      parts: form.parts.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    });
  };

  return (
    <div className="task-form-fields">
      {lockNote ? <p className="form-note">{lockNote}</p> : null}

      <div className="form-row">
        <div>
          <label className="field-label" htmlFor={`${prefix}-title`}>
            {titleLabel}
          </label>
          <input
            id={`${prefix}-title`}
            className="field"
            value={form.title}
            maxLength={160}
            onChange={(event) => update({ title: event.target.value })}
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${prefix}-duration`}>
            Duration (minutes)
          </label>
          <input
            id={`${prefix}-duration`}
            className="field"
            type="number"
            min="1"
            max="10080"
            value={form.durationMinutes}
            disabled={locked('durationMinutes')}
            onChange={(event) => update({ durationMinutes: event.target.value })}
            required
          />
        </div>
      </div>

      <div>
        <label className="field-label" htmlFor={`${prefix}-description`}>
          Description
        </label>
        <textarea
          id={`${prefix}-description`}
          className="field"
          rows={2}
          maxLength={2000}
          value={form.description}
          onChange={(event) => update({ description: event.target.value })}
        />
      </div>

      <div className="form-row">
        <div>
          <label className="field-label" htmlFor={`${prefix}-window-start`}>
            Window start
          </label>
          <input
            id={`${prefix}-window-start`}
            className="field"
            type="datetime-local"
            value={form.windowStart}
            disabled={locked('windowStart')}
            onChange={(event) => update({ windowStart: event.target.value })}
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${prefix}-window-end`}>
            Window end
          </label>
          <input
            id={`${prefix}-window-end`}
            className="field"
            type="datetime-local"
            value={form.windowEnd}
            disabled={locked('windowEnd')}
            onChange={(event) => update({ windowEnd: event.target.value })}
          />
        </div>
      </div>
      <div className="form-inline-actions">
        <button
          type="button"
          className="link-button"
          disabled={locked('windowStart') || locked('windowEnd')}
          onClick={() => update({ windowStart: '', windowEnd: '' })}
        >
          Clear window
        </button>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={Boolean(form.bayRequired)}
            disabled={locked('bayRequired')}
            onChange={(event) => update({ bayRequired: event.target.checked })}
          />
          <span>Requires a maintenance bay</span>
        </label>
      </div>

      <div>
        <span className="field-label">Qualification slots</span>
        <div className="qualification-rows">
          {form.qualifications.map((row, index) => {
            // While the reference list is still loading, keep the <select> (with placeholder
            // and Custom…) so the field type does not flip once options arrive.
            const isCustom =
              qualificationsFailed ||
              customRows.has(index) ||
              (row.qualification !== '' &&
                reference.length > 0 &&
                !reference.includes(row.qualification));
            const selectValue =
              row.qualification === '' || reference.includes(row.qualification)
                ? row.qualification
                : '__custom__';
            return (
              <div className="qualification-row" key={index}>
                {isCustom ? (
                  <input
                    className="field"
                    aria-label={`Qualification ${index + 1}`}
                    placeholder="Qualification name"
                    value={row.qualification}
                    disabled={locked('qualifications')}
                    onChange={(event) =>
                      setQualificationRow(index, { qualification: event.target.value })
                    }
                  />
                ) : (
                  <select
                    className="field"
                    aria-label={`Qualification ${index + 1}`}
                    value={selectValue}
                    disabled={locked('qualifications')}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === '__custom__') {
                        setCustomRows((current) => new Set(current).add(index));
                        setQualificationRow(index, { qualification: '' });
                      } else {
                        setCustomRows((current) => {
                          const next = new Set(current);
                          next.delete(index);
                          return next;
                        });
                        setQualificationRow(index, { qualification: value });
                      }
                    }}
                  >
                    <option value="">Select qualification</option>
                    {reference.map((qualification) => (
                      <option key={qualification} value={qualification}>
                        {qualification}
                      </option>
                    ))}
                    <option value="__custom__">Custom…</option>
                  </select>
                )}
                <input
                  className="field qualification-count"
                  type="number"
                  min="1"
                  max="20"
                  aria-label={`Qualification count ${index + 1}`}
                  value={row.count}
                  disabled={locked('qualifications')}
                  onChange={(event) =>
                    setQualificationRow(index, { count: event.target.value })
                  }
                />
                <button
                  type="button"
                  className="link-button"
                  disabled={locked('qualifications') || form.qualifications.length <= 1}
                  aria-label={`Remove qualification slot ${index + 1}`}
                  onClick={() =>
                    update({
                      qualifications: form.qualifications.filter(
                        (_, rowIndex) => rowIndex !== index,
                      ),
                    })
                  }
                >
                  Remove
                </button>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          className="link-button"
          disabled={locked('qualifications')}
          onClick={() =>
            update({
              qualifications: [...form.qualifications, { qualification: '', count: 1 }],
            })
          }
        >
          Add slot
        </button>
      </div>

      <div>
        <span className="field-label">Parts</span>
        {form.parts.length === 0 ? (
          <p className="card-footnote">No parts required.</p>
        ) : (
          <div className="parts-rows">
            {form.parts.map((row, index) => {
              const known = partOptions.some((part) => String(part.id) === row.partId);
              const selectedPart =
                partOptions.find((part) => String(part.id) === row.partId) ?? null;
              return (
                <div className="parts-row-group" key={index}>
                  <div className="parts-row">
                    <select
                      className="field"
                      aria-label={`Part ${index + 1}`}
                      value={row.partId}
                      disabled={locked('parts')}
                      onChange={(event) => setPartRow(index, { partId: event.target.value })}
                    >
                      <option value="">Select part</option>
                      {!known && row.partId ? (
                        <option value={row.partId}>{row.partId}</option>
                      ) : null}
                      {partOptions.map((part) => (
                        <option key={part.id} value={part.id}>
                          {part.sku}
                          {part.name ? ` · ${part.name}` : ''}
                        </option>
                      ))}
                    </select>
                    <input
                      className="field qualification-count"
                      type="number"
                      min="1"
                      max={PART_QUANTITY_MAX}
                      aria-label={`Part quantity ${index + 1}`}
                      value={row.quantity}
                      disabled={locked('parts')}
                      onChange={(event) => setPartRow(index, { quantity: event.target.value })}
                    />
                    <button
                      type="button"
                      className="link-button"
                      disabled={locked('parts')}
                      aria-label={`Remove part ${index + 1}`}
                      onClick={() =>
                        update({
                          parts: form.parts.filter((_, rowIndex) => rowIndex !== index),
                        })
                      }
                    >
                      Remove
                    </button>
                  </div>
                  {selectedPart ? (
                    <PartStockNote part={selectedPart} requestedQty={Number(row.quantity)} />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        <button
          type="button"
          className="link-button"
          disabled={locked('parts') || partOptions.length === 0}
          onClick={() => update({ parts: [...form.parts, { partId: '', quantity: 1 }] })}
        >
          Add part
        </button>
      </div>
    </div>
  );
}
