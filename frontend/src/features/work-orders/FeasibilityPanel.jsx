import { useEffect, useRef, useState } from 'react';

import { api } from '../../shared/api.js';
import { formatDateTime } from '../../shared/time.js';
import { StatusTag } from '../../shared/ui.jsx';

const DEBOUNCE_MS = 350;
const MAX_CHIPS = 3;

// Plain pills for people and bays; only the overflow control is interactive.
function CapabilityChips({ items, kind }) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) {
    return (
      <span className="feasibility-empty">
        {kind === 'bay' ? 'None available at that slot' : 'No eligible technician at that slot'}
      </span>
    );
  }
  const collapsible = items.length > MAX_CHIPS;
  const visible = collapsible && !expanded ? items.slice(0, MAX_CHIPS) : items;
  const rest = items.length - MAX_CHIPS;
  return (
    <>
      {visible.map((item) => (
        <span className="feasibility-chip" key={item.id ?? item.code ?? item.name}>
          {item.name ? <span className="feasibility-chip-name">{item.name}</span> : null}
          {item.code && item.code !== item.name ? (
            <span className="feasibility-chip-code u-mono">{item.code}</span>
          ) : null}
        </span>
      ))}
      {collapsible ? (
        <button
          type="button"
          className="feasibility-more"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show less' : `and ${rest} more`}
        </button>
      ) : null}
    </>
  );
}

function CapabilityRow({ label, items, kind }) {
  return (
    <div className="feasibility-row">
      <span className="feasibility-row-label">{label}</span>
      <span className="feasibility-chips">
        <CapabilityChips items={items} kind={kind} />
      </span>
    </div>
  );
}

export default function FeasibilityPanel({ draft = null, excludeTaskId = null, onResult }) {
  const [state, setState] = useState({ status: 'idle', result: null });
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const draftKey = draft ? JSON.stringify(draft) : '';

  useEffect(() => {
    if (!draft || !draftKey) {
      setState({ status: 'idle', result: null });
      return undefined;
    }
    let cancelled = false;
    setState({ status: 'checking', result: null });
    const timer = setTimeout(async () => {
      try {
        const payload = { ...JSON.parse(draftKey) };
        if (excludeTaskId) {
          payload.excludeTaskId = excludeTaskId;
        }
        const result = await api.availability.feasibility(payload);
        if (cancelled) {
          return;
        }
        setState({ status: 'ready', result });
        onResultRef.current?.(result);
      } catch {
        if (!cancelled) {
          setState({ status: 'unavailable', result: null });
        }
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [draftKey, excludeTaskId]);

  if (!draft || state.status === 'idle') {
    return null;
  }

  if (state.status === 'checking') {
    return (
      <div className="feasibility-panel" aria-live="polite">
        <p className="loading-line">Checking assignment…</p>
      </div>
    );
  }

  if (state.status === 'unavailable') {
    return (
      <div className="feasibility-panel" aria-live="polite">
        <p className="feasibility-muted">Assignment check unavailable</p>
      </div>
    );
  }

  const result = state.result;
  const feasible = result.status === 'available';
  const technicians = result.eligibleTechnicians ?? [];
  const bays = result.eligibleBays ?? [];
  const parts = result.parts ?? [];

  return (
    <div className="feasibility-panel" aria-live="polite">
      <div className="feasibility-head">
        <span className="field-label">Assignment check</span>
        <StatusTag tone={feasible ? 'approved' : 'conflict'}>
          {feasible ? 'Feasible' : 'Conflict'}
        </StatusTag>
      </div>

      {feasible ? (
        <p className="feasibility-line">
          Earliest slot: <strong>{formatDateTime(result.suggestedStartAt)}</strong>
        </p>
      ) : (
        <ul className="feasibility-reasons">
          {(result.reasons ?? []).map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      <CapabilityRow label="Technicians" items={technicians} kind="technician" />
      <CapabilityRow label="Bays" items={bays} kind="bay" />

      {parts.length ? (
        <table className="feasibility-parts">
          <thead>
            <tr>
              <th>Part</th>
              <th className="is-right">Required</th>
              <th className="is-right">Available</th>
              <th aria-label="Sufficient" />
            </tr>
          </thead>
          <tbody>
            {parts.map((part) => (
              <tr key={part.partId}>
                <td className="u-mono">{part.sku ?? part.partId}</td>
                <td className="is-right">{part.requiredQty}</td>
                <td className="is-right">{part.availableQty}</td>
                <td className="is-right" aria-label={part.sufficient ? 'Sufficient' : 'Short'}>
                  {part.sufficient ? '✓' : '✗'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
