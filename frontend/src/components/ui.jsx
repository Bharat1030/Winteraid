import { PICKUP_STATUS, fmtDate, isDemo, num, pct } from '../format';
import { useApi } from '../hooks';
import { itemLabel } from '../format';

export function Loading({ label = 'Loading…' }) {
  return <p className="muted" role="status">{label}</p>;
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="notice notice-bad" role="alert">
      <p>{error?.message || 'Something went wrong.'}</p>
      {onRetry && <button className="btn btn-ghost" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p className="muted">{children}</p>
    </div>
  );
}

export function StatCard({ label, value, hint }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function DemoBadge({ name }) {
  return isDemo(name) ? <span className="badge badge-demo" title="Sample data for demonstration">Demo data</span> : null;
}

export function UrgencyBadge({ urgency }) {
  const cls = urgency === 'HIGH' ? 'badge-bad' : urgency === 'LOW' ? 'badge-good' : 'badge-warn';
  const text = urgency === 'HIGH' ? 'High urgency' : urgency === 'LOW' ? 'Low urgency' : 'Medium urgency';
  return <span className={`badge ${cls}`}>{text}</span>;
}

export function Progress({ label, max, allocated = 0, delivered = 0 }) {
  const d = pct(delivered, max);
  const a = pct(Math.max(0, allocated - delivered), max);
  return (
    <div>
      <div className="progress" role="progressbar" aria-label={label}
           aria-valuemin={0} aria-valuemax={max} aria-valuenow={allocated}>
        <span className="seg-delivered" style={{ width: `${d}%` }} />
        <span className="seg-allocated" style={{ width: `${a}%` }} />
      </div>
      <p className="legend">
        <span><i className="dot seg-delivered" />Delivered {num(delivered)}</span>
        <span><i className="dot seg-allocated" />On the way {num(Math.max(0, allocated - delivered))}</span>
        <span><i className="dot dot-empty" />Still needed {num(Math.max(0, max - allocated))}</span>
      </p>
    </div>
  );
}

export function ItemFilter({ value, onChange }) {
  const { data } = useApi('/item-types');
  return (
    <label className="field inline">
      <span>Item type</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All items</option>
        {(data || []).map((t) => <option key={t} value={t}>{itemLabel(t)}</option>)}
      </select>
    </label>
  );
}

export function Updated({ at }) {
  return at ? <span className="muted small">Updated {fmtDate(at)}</span> : null;
}

export function PickupBadge({ status }) {
  const s = PICKUP_STATUS[status] || { label: status, cls: 'badge-ice' };
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}