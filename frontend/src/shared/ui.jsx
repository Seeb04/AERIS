export function PageHeader({ title, context, actions }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {context ? <p className="page-context">{context}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function Card({ children, className = '' }) {
  return <section className={`card ${className}`.trim()}>{children}</section>;
}

export function SectionHeader({ title, action, hint }) {
  return (
    <div className="section-head">
      <div>
        <h3>{title}</h3>
        {hint ? <p className="section-hint">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function MetricCard({ label, value, hint, onChart }) {
  return (
    <article className="metric">
      <div className="metric-label">
        <span className="metric-square" aria-hidden="true" />
        {label}
      </div>
      <div className="metric-value u-tabular">{value}</div>
      <div className="metric-foot">
        <span>{hint}</span>
        {onChart ? (
          <button type="button" className="link-button" onClick={onChart}>
            View chart
          </button>
        ) : null}
      </div>
    </article>
  );
}

const TAG_LABELS = {
  approved: 'solid',
  proposed: 'dashed',
  draft: 'dashed',
  requested: 'plain',
  conflict: 'solid',
  progress: 'solid',
  paid: 'solid',
  unpaid: 'plain',
  partial: 'solid',
  overdue: 'solid',
};

export function StatusTag({ tone = 'requested', children }) {
  return (
    <span className={`tag tag-${tone} tag-${TAG_LABELS[tone] ?? 'plain'}`}>
      <span className="tag-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function FlightStrip({ code, title, meta, time, status, tone, onClick, alert }) {
  const Element = onClick ? 'button' : 'div';
  return (
    <Element
      type={onClick ? 'button' : undefined}
      className={`flight-strip ${onClick ? 'is-clickable' : ''}`.trim()}
      onClick={onClick}
    >
      <span className={`strip-rule tone-${tone}`} aria-hidden="true" />
      <span className="strip-code u-mono">{code}</span>
      <span className="strip-main">
        <span className="strip-title">{title}</span>
        {meta ? <span className="strip-meta">{meta}</span> : null}
        {alert ? <span className="strip-alert">! {alert}</span> : null}
      </span>
      <span className="strip-time u-mono">{time}</span>
      <span className="strip-status">
        <StatusTag tone={tone}>{status}</StatusTag>
      </span>
    </Element>
  );
}

export function Alert({ tone = 'info', title, children, action }) {
  return (
    <div
      className={`alert alert-${tone}`}
      role={tone === 'conflict' ? 'alert' : 'status'}
      aria-live={tone === 'conflict' ? 'assertive' : 'polite'}
    >
      <div>
        <strong>{title}</strong>
        {children ? <p>{children}</p> : null}
      </div>
      {action ? <span className="alert-action">{action}</span> : null}
    </div>
  );
}

export function Tabs({ items, active, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((item) => (
        <button
          key={item}
          type="button"
          role="tab"
          aria-selected={active === item}
          className={`tab ${active === item ? 'is-active' : ''}`.trim()}
          onClick={() => onChange(item)}
        >
          {item}
        </button>
      ))}
    </div>
  );
}

export function DataTable({ columns, rows, empty = 'No records.' }) {  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} className={column.align === 'right' ? 'is-right' : ''}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="table-empty">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={row.id ?? row.code ?? row.number ?? row.name ?? index}>
                {columns.map((column) => (
                  <td key={column.key} className={column.align === 'right' ? 'is-right' : ''}>
                    {column.render ? column.render(row) : row[column.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function TableSkeleton({ rows = 5, columns = 6 }) {
  return (
    <div className="skeleton-table" aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <div className="skeleton-row" key={row}>
          {Array.from({ length: columns }, (_, column) => (
            <span className="skeleton skeleton-cell" key={column} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 4 }) {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <div className="skeleton-list-row" key={row}>
          <span className="skeleton skeleton-avatar" />
          <span className="skeleton skeleton-cell" />
          <span className="skeleton skeleton-pill" />
        </div>
      ))}
    </div>
  );
}

export function BlockSkeleton({ lines = 4 }) {
  return (
    <div className="skeleton-block" aria-hidden="true">
      {Array.from({ length: lines }, (_, line) => (
        <span
          className="skeleton skeleton-cell"
          key={line}
          style={{ width: `${92 - line * 14}%` }}
        />
      ))}
    </div>
  );
}

export function Modal({ open, title, micro, onClose, children }) {
  if (!open) {
    return null;
  }
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            {micro ? <div className="modal-micro u-micro">{micro}</div> : null}
            <h3>{title}</h3>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Chart({ series, labels }) {
  const max = Math.max(...series, 1);
  return (
    <div className="chart">
      <div className="chart-bars">
        {series.map((value, index) => (
          <div className="chart-column" key={labels?.[index] ?? index}>
            <div className="chart-bar" style={{ height: `${Math.round((value / max) * 100)}%` }} />
            <span className="chart-label">{labels?.[index] ?? value}</span>
          </div>
        ))}
      </div>
      <div className="chart-trend" aria-hidden="true" />
    </div>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="empty-state">
      <h4>{title}</h4>
      {children ? <p>{children}</p> : null}
    </div>
  );
}
