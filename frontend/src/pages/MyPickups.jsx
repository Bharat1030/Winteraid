import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import PickupSummary from '../components/PickupSummary';
import PrivateDetails from '../components/PrivateDetails';
import { Empty, ErrorBox, Loading } from '../components/ui';
import { useApi, useNameMaps } from '../hooks';
import { ACTIVE_PICKUP } from '../format';

function Actions({ pickup, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState('');

  async function change(status, noteText) {
    setBusy(true); setError(null);
    try {
      await api.put(`/pickups/${pickup.pickupId}/status`,
        { status, ...(noteText ? { note: noteText } : {}) }, { auth: true });
      setReporting(false); setNote('');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      await onChanged(); // always refresh: the server is the source of truth
    }
  }

  const cancel = () => {
    if (window.confirm('Cancel this pickup? The supplies go back to the collection point and the shelter need re-opens.')) change('CANCELLED');
  };

  return (
    <div>
      <div className="btn-row">
        {pickup.status === 'CLAIMED' && (
          <>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => change('PICKED_UP')}>I have collected the supplies</button>
            <button className="btn btn-danger btn-sm" disabled={busy} onClick={cancel}>Cancel pickup</button>
          </>
        )}
        {pickup.status === 'PICKED_UP' && (
          <>
            <button className="btn btn-good btn-sm" disabled={busy} onClick={() => change('DELIVERED')}>Mark as delivered</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setReporting((r) => !r)}>Report a problem</button>
          </>
        )}
      </div>
      {pickup.status === 'PICKED_UP' && (
        <p className="muted small">Once supplies are collected, a pickup can no longer be cancelled. Report a problem and an administrator will resolve it.</p>
      )}
      {reporting && (
        <form className="claim-form" onSubmit={(e) => { e.preventDefault(); change('ISSUE_REPORTED', note.trim()); }}>
          <label className="field" style={{ flex: 1, minWidth: 220 }}>
            <span>What went wrong?</span>
            <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} required />
          </label>
          <button className="btn btn-danger btn-sm" disabled={busy || !note.trim()}>Send to administrator</button>
        </form>
      )}
      {error && <p className="notice notice-bad" role="alert">{error.message}</p>}
    </div>
  );
}

export default function MyPickups() {
  const { data, loading, error, reload } = useApi('/pickups', { auth: true, refreshMs: 15000 });
  const names = useNameMaps();

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const mine = (data || []).filter((p) => p.isMine);
  const active = mine.filter((p) => ACTIVE_PICKUP.includes(p.status));
  const rest = mine.filter((p) => !ACTIVE_PICKUP.includes(p.status));

  return (
    <>
      <h1>My pickups</h1>
      <p className="muted">
        Addresses and contact details appear here only while a pickup is active.
      </p>

      {mine.length === 0 && (
        <Empty title="You have no pickups yet">
          <Link to="/volunteer">Find an opportunity</Link> and claim one to get started.
        </Empty>
      )}

      {active.length > 0 && <h2>Active</h2>}
      <div className="card-grid">
        {active.map((p) => (
          <article className="card" key={p.pickupId}>
            <PickupSummary pickup={p} names={names} />
            <PrivateDetails pointId={p.pointId} requestId={p.requestId} />
            <Actions pickup={p} onChanged={reload} />
          </article>
        ))}
      </div>

      {rest.length > 0 && <h2>History</h2>}
      <div className="card-grid">
        {rest.map((p) => (
          <article className="card" key={p.pickupId}>
            <PickupSummary pickup={p} names={names} />
            {p.status === 'ISSUE_REPORTED' && <p className="muted">An administrator will review this and contact you.</p>}
          </article>
        ))}
      </div>
    </>
  );
}