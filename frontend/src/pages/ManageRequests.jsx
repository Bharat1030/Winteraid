import { useState } from 'react';
import { api } from '../api';
import ItemInput, { toSlug, validSlug } from '../components/ItemInput';
import { DemoBadge, Empty, ErrorBox, Loading, Progress, UrgencyBadge } from '../components/ui';
import { useApi } from '../hooks';
import { FULFILLMENT_LABEL, itemLabel, num } from '../format';

const BLANK = { shelterName: '', area: '', address: '', contactName: '', contactPhone: '', notes: '', itemType: 'blanket', quantityNeeded: '', urgency: 'MEDIUM' };

function UrgencySelect({ value, onChange }) {
  return (
    <label className="field"><span>Urgency</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option>
      </select>
    </label>
  );
}

function CreateRequest({ options, onCreated }) {
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    const slug = toSlug(f.itemType);
    const q = Number(f.quantityNeeded);
    if (!validSlug(slug)) { setError('Enter an item name such as "blanket".'); return; }
    if (!Number.isInteger(q) || q < 1) { setError('Quantity must be a whole number of 1 or more.'); return; }
    const body = { shelterName: f.shelterName.trim(), area: f.area.trim(), address: f.address.trim(),
      itemType: slug, quantityNeeded: q, urgency: f.urgency };
    for (const k of ['contactName', 'contactPhone', 'notes']) if (f[k].trim()) body[k] = f[k].trim();
    setBusy(true);
    try {
      await api.post('/shelter-requests', body, { auth: true });
      setF(BLANK);
      await onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>Post a supply request</h2>
      <div className="form-grid">
        <label className="field"><span>Shelter name</span><input value={f.shelterName} onChange={set('shelterName')} required maxLength={100} /></label>
        <label className="field"><span>General area (shown publicly)</span>
          <input value={f.area} onChange={set('area')} required maxLength={100} placeholder="Haridwar, Uttarakhand" /></label>
        <label className="field"><span>Full address (private)</span><input value={f.address} onChange={set('address')} required maxLength={300} /></label>
        <label className="field"><span>Contact name (private)</span><input value={f.contactName} onChange={set('contactName')} maxLength={100} /></label>
        <label className="field"><span>Contact phone (private)</span><input value={f.contactPhone} onChange={set('contactPhone')} maxLength={30} inputMode="tel" /></label>
        <ItemInput label="Item needed" required value={f.itemType} options={options} onChange={(v) => setF((x) => ({ ...x, itemType: v }))} />
        <label className="field"><span>Quantity needed</span>
          <input type="number" min="1" step="1" value={f.quantityNeeded} onChange={set('quantityNeeded')} required /></label>
        <UrgencySelect value={f.urgency} onChange={(v) => setF((x) => ({ ...x, urgency: v }))} />
      </div>
      <label className="field"><span>Private notes for volunteers (for example, gate or timing instructions)</span>
        <textarea rows={2} maxLength={500} value={f.notes} onChange={set('notes')} /></label>
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      <div className="btn-row">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Post request'}</button>
      </div>
    </form>
  );
}

function EditRequest({ r, onDone, onCancel }) {
  const [f, setF] = useState({
    shelterName: r.shelterName ?? '', area: r.area ?? '', address: r.address ?? '',
    contactName: r.contactName ?? '', contactPhone: r.contactPhone ?? '', notes: r.notes ?? '',
    quantityNeeded: String(r.quantityNeeded), urgency: r.urgency ?? 'MEDIUM',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    const q = Number(f.quantityNeeded);
    if (!Number.isInteger(q) || q < 1) { setError('Quantity must be a whole number of 1 or more.'); return; }
    const body = { shelterName: f.shelterName.trim(), area: f.area.trim(), address: f.address.trim(), urgency: f.urgency };
    if (q !== r.quantityNeeded) body.quantityNeeded = q;
    for (const k of ['contactName', 'contactPhone', 'notes']) if (f[k].trim()) body[k] = f[k].trim();
    setBusy(true);
    try {
      await api.put(`/shelter-requests/${r.requestId}`, body, { auth: true });
      await onDone();
    } catch (err) {
      setError(err.message); // e.g. cannot reduce below what volunteers already claimed
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="form-grid">
        <label className="field"><span>Shelter name</span><input value={f.shelterName} onChange={set('shelterName')} required maxLength={100} /></label>
        <label className="field"><span>General area (public)</span><input value={f.area} onChange={set('area')} required maxLength={100} /></label>
        <label className="field"><span>Full address (private)</span><input value={f.address} onChange={set('address')} required maxLength={300} /></label>
        <label className="field"><span>Contact name (private)</span><input value={f.contactName} onChange={set('contactName')} maxLength={100} /></label>
        <label className="field"><span>Contact phone (private)</span><input value={f.contactPhone} onChange={set('contactPhone')} maxLength={30} /></label>
        <label className="field"><span>Quantity needed ({itemLabel(r.itemType)})</span>
          <input type="number" min="1" step="1" value={f.quantityNeeded} onChange={set('quantityNeeded')} required />
          <small className="muted">Cannot go below the {num(r.quantityAllocated)} already claimed.</small></label>
        <UrgencySelect value={f.urgency} onChange={(v) => setF((x) => ({ ...x, urgency: v }))} />
      </div>
      <label className="field"><span>Private notes</span>
        <textarea rows={2} maxLength={500} value={f.notes} onChange={set('notes')} /></label>
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      <div className="btn-row">
        <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function RequestCard({ r, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const closed = r.status === 'CLOSED';

  async function setStatus(status) {
    if (status === 'CLOSED' && !window.confirm('Close this request? It will no longer appear as an opportunity. Pickups already claimed continue as normal.')) return;
    setBusy(true); setError('');
    try {
      await api.put(`/shelter-requests/${r.requestId}`, { status }, { auth: true });
      await onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card">
      <header className="card-head">
        <h3>{r.shelterName}</h3>
        <DemoBadge name={r.shelterName} />
      </header>
      <p className="row-gap">
        <UrgencyBadge urgency={r.urgency} />
        <span className="badge badge-ice">{FULFILLMENT_LABEL[r.fulfillment]}</span>
        {closed && <span className="badge badge-warn">Closed</span>}
      </p>
      <p><strong>{num(r.quantityNeeded)}</strong> × {itemLabel(r.itemType)} requested</p>
      <Progress label={`Coverage for ${r.shelterName}`} max={r.quantityNeeded}
                allocated={r.quantityAllocated} delivered={r.quantityDelivered} />
      {editing ? (
        <EditRequest r={r} onCancel={() => setEditing(false)} onDone={async () => { setEditing(false); await onChanged(); }} />
      ) : (
        <div className="details-box">
          <p><strong>Public listing shows:</strong> {r.area ?? 'no area set'}</p>
          <p>{r.address}</p>
          {r.contactName && <p>Contact: {r.contactName}</p>}
          {r.contactPhone && <p>Phone: {r.contactPhone}</p>}
          {r.notes && <p className="muted">Notes: {r.notes}</p>}
          <div className="btn-row">
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>Edit request</button>
            {closed
              ? <button className="btn btn-good btn-sm" disabled={busy} onClick={() => setStatus('ACTIVE')}>Reopen</button>
              : <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => setStatus('CLOSED')}>Close request</button>}
          </div>
        </div>
      )}
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
    </article>
  );
}

export default function ManageRequests() {
  const { data, loading, error, reload } = useApi('/my/shelter-requests', { auth: true });
  const types = useApi('/item-types');
  const options = types.data || [];
  const [showCreate, setShowCreate] = useState(false);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const formOpen = showCreate || (data && data.length === 0);
  return (
    <>
      {formOpen ? (
        <CreateRequest options={options} onCreated={async () => { setShowCreate(false); await reload(); }} />
      ) : (
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>Post a new request</button>
      )}
      {data.length === 0 && <Empty title="No requests yet">Post your first one above.</Empty>}
      <div className="card-grid" style={{ marginTop: '1rem' }}>
        {data.map((r) => <RequestCard key={r.requestId} r={r} onChanged={reload} />)}
      </div>
    </>
  );
}