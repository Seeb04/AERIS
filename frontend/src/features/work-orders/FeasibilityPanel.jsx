import { useEffect, useRef, useState } from 'react';

import { api } from '../../shared/api.js';
import { formatDateTime } from '../../shared/time.js';
import { StatusTag } from '../../shared/ui.jsx';

const DEBOUNCE_MS = 350;

function technicianSummary(names) {
  if (!names.length) {
    return 'No eligible technician at that slot.';
  }
  if (names.length <= 3) {
    return names.join(', ');
  }
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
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
  const technicians = (result.eligibleTechnicians ?? []).map((item) => item.name);
  const bays = (result.eligibleBays ?? []).map((item) => item.code ?? item.name);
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

      <p className="feasibility-line">
        Technicians: {technicianSummary(technicians)}
      </p>
      <p className="feasibility-line">
        Bays: {bays.length ? bays.join(', ') : 'None available at that slot'}
      </p>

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
