import { useState } from 'react';
import { api } from '../api';
import PickupSummary from '../components/PickupSummary';
import { Empty, ErrorBox, Loading, StatCard } from '../components/ui';
import { useApi, useNameMaps } from '../hooks';
import { PICKUP_STATUS, num } from '../format';

function AdminActions({ pickup, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  const n = note.trim();

  async function run(fn) {
    setBusy(true); setError(null);
    try { await fn(); setNote(''); } catch (e) { setError(e); } finally { setBusy(false); await onChanged(); }
  }
  const resolve = (resolution, question) => {
    if (!window.confirm(`${question} This updates stock and shelter totals.`)) return;
    run(() => api.post(`/admin/pickups/${pickup.pickupId}/resolve`, { resolution, ...(n ? { note: n } : {}) }, { auth: true }));
  };
  const cancel = () => {
    if (!window.confirm('Cancel this claimed pickup? Stock and the shelter need are restored.')) return;
    run(() => api.put(`/pickups/${pickup.pickupId}/status`, { status: 'CANCELLED', ...(n ? { note: n } : {}) }, { auth: true }));
  };

  const resolvable = pickup.status === 'PICKED_UP' || pickup.status === 'ISSUE_REPORTED';
  if (!resolvable && pickup.status !== 'CLAIMED') return null;

  return (
    <div>
      <label className="field" style={{ marginTop: '.75rem' }}>
        <span>Note (optional)</span>
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="btn-row">
        {resolvable && (
          <>
            <button className="btn btn-good btn-sm" disabled={busy} onClick={() => resolve('DELIVERED', 'Confirm this was delivered?')}>Confirm delivered</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => resolve('RETURNED', 'Mark goods as returned to the collection point?')}>Returned to point</button>
            <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => resolve('LOST', 'Mark these supplies as lost?')}>Mark lost</button>
          </>
        )}
        {pickup.status === 'CLAIMED' && (
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={cancel}>Cancel claim</button>
        )}
      </div>
      {error && <p className="notice notice-bad" role="alert">{error.message}</p>}
    </div>
  );
}

export default function Admin() {
  const { data, loading, error, reload } = useApi('/pickups', { auth: true, refreshMs: 15000 });
  const names = useNameMaps();
  const [filter, setFilter] = useState('ALL');

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const all = data || [];
  const count = (s) => all.filter((p) => p.status === s).length;
  const shown = filter === 'ALL' ? all : all.filter((p) => p.status === filter);

  return (
    <>
      <h1>Administration</h1>
      <p className="muted">All pickups across the system. Resolution actions are enforced on the server for administrators only.</p>

      <div className="stat-grid">
        <StatCard label="Needs attention" value={num(count('ISSUE_REPORTED'))} hint="Issues reported" />
        <StatCard label="Claimed" value={num(count('CLAIMED'))} />
        <StatCard label="On the way" value={num(count('PICKED_UP'))} />
        <StatCard label="Delivered" value={num(count('DELIVERED'))} />
      </div>

      <div className="toolbar">
        <label className="field inline">
          <span>Show</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="ALL">All pickups ({all.length})</option>
            {Object.entries(PICKUP_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label} ({count(k)})</option>)}
          </select>
        </label>
      </div>

      {shown.length === 0 && <Empty title="Nothing to show">No pickups match this filter.</Empty>}
      <div className="card-grid">
        {shown.map((p) => {
          const noteEntry = [...(p.history || [])].reverse().find((h) => h.note);
          return (
            <article className="card" key={p.pickupId}>
              <PickupSummary pickup={p} names={names} />
              {noteEntry && <p className="quote">Note: {noteEntry.note}</p>}
              <AdminActions pickup={p} onChanged={reload} />
            </article>
          );
        })}
      </div>
    </>
  );
}