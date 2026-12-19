import { useState } from 'react';
import { api } from '../api';
import ItemInput, { toSlug, validSlug } from '../components/ItemInput';
import { DemoBadge, Empty, ErrorBox, Loading } from '../components/ui';
import { useApi } from '../hooks';
import { itemLabel, num } from '../format';

const BLANK = { name: '', area: '', address: '', contactName: '', contactPhone: '' };

function CreatePoint({ options, onCreated }) {
  const [f, setF] = useState(BLANK);
  const [rows, setRows] = useState([{ itemType: 'blanket', quantity: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setRow = (i, k, v) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function submit(e) {
    e.preventDefault();
    setError('');
    const inventory = [];
    for (const r of rows) {
      if (!r.itemType.trim() && !r.quantity) continue;
      const slug = toSlug(r.itemType);
      const q = Number(r.quantity);
      if (!validSlug(slug)) { setError(`"${r.itemType}" is not a valid item name.`); return; }
      if (!Number.isInteger(q) || q < 1) { setError('Each stock quantity must be a whole number of 1 or more.'); return; }
      inventory.push({ itemType: slug, quantity: q });
    }
    const body = { name: f.name.trim(), area: f.area.trim(), address: f.address.trim(), inventory };
    if (f.contactName.trim()) body.contactName = f.contactName.trim();
    if (f.contactPhone.trim()) body.contactPhone = f.contactPhone.trim();
    setBusy(true);
    try {
      await api.post('/collection-points', body, { auth: true });
      setF(BLANK);
      setRows([{ itemType: 'blanket', quantity: '' }]);
      await onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>Register a collection point</h2>
      <div className="form-grid">
        <label className="field"><span>Name</span>
          <input value={f.name} onChange={set('name')} required maxLength={100} /></label>
        <label className="field"><span>General area (shown publicly)</span>
          <input value={f.area} onChange={set('area')} required maxLength={100} placeholder="Rishikesh, Uttarakhand" /></label>
        <label className="field"><span>Full address (private)</span>
          <input value={f.address} onChange={set('address')} required maxLength={300} /></label>
        <label className="field"><span>Contact name (private)</span>
          <input value={f.contactName} onChange={set('contactName')} maxLength={100} /></label>
        <label className="field"><span>Contact phone (private)</span>
          <input value={f.contactPhone} onChange={set('contactPhone')} maxLength={30} inputMode="tel" /></label>
      </div>
      <h3>Starting stock</h3>
      {rows.map((r, i) => (
        <div className="stock-row" key={i}>
          <ItemInput label="Item" value={r.itemType} options={options} onChange={(v) => setRow(i, 'itemType', v)} />
          <label className="field"><span>Quantity</span>
            <input type="number" min="1" step="1" value={r.quantity} style={{ width: '7rem' }}
                   onChange={(e) => setRow(i, 'quantity', e.target.value)} /></label>
          {rows.length > 1 && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ marginBottom: '.5rem' }}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Remove row</button>
          )}
        </div>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows((rs) => [...rs, { itemType: '', quantity: '' }])}>
        + Add another item
      </button>
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      <div className="btn-row">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Register collection point'}</button>
      </div>
    </form>
  );
}

function StockForm({ point, options, onChanged }) {
  const [item, setItem] = useState('');
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function adjust(sign) {
    setError(''); setDone('');
    const slug = toSlug(item);
    const q = Number(qty);
    if (!validSlug(slug)) { setError('Enter an item name such as "blanket".'); return; }
    if (!Number.isInteger(q) || q < 1) { setError('Quantity must be a whole number of 1 or more.'); return; }
    if (sign < 0 && !window.confirm(`Remove ${q} × ${itemLabel(slug)} from stock? Use this for items that left the collection point.`)) return;
    setBusy(true);
    try {
      const res = await api.put(`/collection-points/${point.pointId}/inventory`,
        { itemType: slug, delta: sign * q }, { auth: true });
      setDone(`${itemLabel(slug)} stock is now ${num(res.data.quantityAvailable)}.`);
      setQty('');
      await onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h4 style={{ marginBottom: '.25rem' }}>Adjust stock</h4>
      <p className="muted small">Stock already claimed by volunteers is not affected.</p>
      <div className="stock-row">
        <ItemInput label="Item" value={item} options={options} onChange={setItem} />
        <label className="field"><span>Quantity</span>
          <input type="number" min="1" step="1" value={qty} style={{ width: '7rem' }}
                 onChange={(e) => setQty(e.target.value)} /></label>
        <div className="btn-row" style={{ marginTop: 0, marginBottom: '.5rem' }}>
          <button className="btn btn-good btn-sm" disabled={busy} onClick={() => adjust(1)}>Add stock</button>
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => adjust(-1)}>Remove stock</button>
        </div>
      </div>
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      {done && <p className="notice notice-good" role="status">{done}</p>}
    </div>
  );
}

function EditPoint({ point, onDone, onCancel }) {
  const [f, setF] = useState({
    name: point.name ?? '', area: point.area ?? '', address: point.address ?? '',
    contactName: point.contactName ?? '', contactPhone: point.contactPhone ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    const body = { name: f.name.trim(), area: f.area.trim(), address: f.address.trim() };
    if (f.contactName.trim()) body.contactName = f.contactName.trim();
    if (f.contactPhone.trim()) body.contactPhone = f.contactPhone.trim();
    try {
      await api.put(`/collection-points/${point.pointId}`, body, { auth: true });
      await onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="form-grid">
        <label className="field"><span>Name</span><input value={f.name} onChange={set('name')} required maxLength={100} /></label>
        <label className="field"><span>General area (public)</span><input value={f.area} onChange={set('area')} required maxLength={100} /></label>
        <label className="field"><span>Full address (private)</span><input value={f.address} onChange={set('address')} required maxLength={300} /></label>
        <label className="field"><span>Contact name (private)</span><input value={f.contactName} onChange={set('contactName')} maxLength={100} /></label>
        <label className="field"><span>Contact phone (private)</span><input value={f.contactPhone} onChange={set('contactPhone')} maxLength={30} /></label>
      </div>
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      <div className="btn-row">
        <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function PointCard({ point, options, onChanged }) {
  const [editing, setEditing] = useState(false);
  return (
    <article className="card">
      <header className="card-head">
        <h3>{point.name}</h3>
        <DemoBadge name={point.name} />
      </header>
      {editing ? (
        <EditPoint point={point} onCancel={() => setEditing(false)}
                   onDone={async () => { setEditing(false); await onChanged(); }} />
      ) : (
        <div className="details-box">
          <p><strong>Public listing shows:</strong> {point.area ?? 'no area set'}</p>
          <p>{point.address}</p>
          {point.contactName && <p>Contact: {point.contactName}</p>}
          {point.contactPhone && <p>Phone: {point.contactPhone}</p>}
          <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>Edit details</button>
        </div>
      )}
      <h4 style={{ marginBottom: '.25rem' }}>Current stock</h4>
      {point.inventory.length === 0 ? <p className="muted">No stock yet.</p> : (
        <ul className="chips">
          {point.inventory.map((i) => (
            <li key={i.itemType} className={i.quantityAvailable > 0 ? 'chip' : 'chip chip-off'}>
              {itemLabel(i.itemType)} <strong>{num(i.quantityAvailable)}</strong>
            </li>
          ))}
        </ul>
      )}
      <StockForm point={point} options={options} onChanged={onChanged} />
    </article>
  );
}

export default function ManagePoints() {
  const { data, loading, error, reload } = useApi('/my/collection-points', { auth: true });
  const types = useApi('/item-types');
  const options = types.data || [];
  const [showCreate, setShowCreate] = useState(false);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const formOpen = showCreate || (data && data.length === 0);
  return (
    <>
      {formOpen ? (
        <CreatePoint options={options} onCreated={async () => { setShowCreate(false); await reload(); }} />
      ) : (
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>Register a new collection point</button>
      )}
      {data.length === 0 && <Empty title="No collection points yet">Register your first one above.</Empty>}
      <div className="card-grid" style={{ marginTop: '1rem' }}>
        {data.map((p) => <PointCard key={p.pointId} point={p} options={options} onChanged={reload} />)}
      </div>
    </>
  );
}