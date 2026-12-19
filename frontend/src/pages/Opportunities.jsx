import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { DemoBadge, Empty, ErrorBox, ItemFilter, Loading, UrgencyBadge } from '../components/ui';
import { useApi } from '../hooks';
import { itemLabel, num } from '../format';

function ClaimForm({ request, source, onClaimed, onChanged }) {
  const [qty, setQty] = useState(String(source.maxClaim));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const keyRef = useRef(null); // one Idempotency-Key per attempt; kept only if the outcome is unknown

  const n = Number(qty);
  const valid = Number.isInteger(n) && n >= 1 && n <= source.maxClaim;
  const id = `qty-${request.requestId}-${source.pointId}`;

  async function submit(e) {
    e.preventDefault();
    if (!valid) return;
    if (!keyRef.current) keyRef.current = crypto.randomUUID();
    setBusy(true); setProblem('');
    try {
      const res = await api.post('/pickups/claim', {
        pointId: source.pointId, requestId: request.requestId, itemType: request.itemType, quantity: n,
      }, { auth: true, headers: { 'Idempotency-Key': keyRef.current } });
      keyRef.current = null;
      onClaimed(res.idempotentReplay
        ? 'That claim was already recorded. Nothing was claimed twice.'
        : `You claimed ${n} × ${itemLabel(request.itemType)} for ${request.shelterName}.`);
      onChanged();
    } catch (err) {
      if (err.status >= 400 && err.status < 500) keyRef.current = null; // definite answer: new key next time
      setProblem(err.message);
      if (err.status === 409) onChanged(); // numbers changed under us: refresh
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="claim-form" onSubmit={submit}>
      <label className="field inline" htmlFor={id}>
        <span className="sr-only">Quantity to claim</span>
        <input id={id} type="number" min="1" max={source.maxClaim} step="1" value={qty}
               onChange={(e) => { setQty(e.target.value); keyRef.current = null; }} />
      </label>
      <button className="btn btn-primary btn-sm" disabled={busy || !valid}>
        {busy ? 'Claiming…' : 'Claim'}
      </button>
      {!valid && <span className="muted small">Enter 1 to {source.maxClaim}</span>}
      {problem && <p className="notice notice-bad" role="alert" style={{ flexBasis: '100%' }}>{problem}</p>}
    </form>
  );
}

export default function Opportunities() {
  const { user } = useAuth();
  const [item, setItem] = useState('');
  const [flash, setFlash] = useState('');
  const path = `/opportunities${item ? `?itemType=${encodeURIComponent(item)}` : ''}`;
  const { data, loading, error, reload } = useApi(path, { refreshMs: 30000 });

  return (
    <>
      <h1>Volunteer opportunities</h1>
      <p className="muted">
        Open shelter needs that a collection point can supply right now. Browse freely; sign in to claim a pickup.
      </p>
      {flash && (
        <p className="notice notice-good" role="status">
          {flash} <Link to="/my-pickups">Go to My pickups</Link>
        </p>
      )}
      <div className="toolbar"><ItemFilter value={item} onChange={setItem} /></div>

      {loading && !data && <Loading />}
      {error && !data && <ErrorBox error={error} onRetry={reload} />}
      {data && data.length === 0 && (
        <Empty title="No opportunities right now">
          Opportunities appear when a shelter needs an item that a collection point has in stock.
        </Empty>
      )}

      <div className="card-grid">
        {(data || []).map((o) => (
          <article className="card" key={o.requestId}>
            <header className="card-head">
              <h2>{o.shelterName}</h2>
              <DemoBadge name={o.shelterName} />
            </header>
            <p className="muted">📍 Deliver to: {o.shelterArea ?? 'Area not provided'}</p>
            <p className="row-gap"><UrgencyBadge urgency={o.urgency} /></p>
            <p><strong>{num(o.quantityOutstanding)}</strong> × {itemLabel(o.itemType)} still needed</p>
            <h3>Pick up from</h3>
            <ul className="plain">
              {o.sources.map((s) => (
                <li key={s.pointId}>
                  <strong>{s.pointName}</strong> <span className="muted">· {s.pointArea ?? 'Area not provided'}</span>
                  <br />
                  {num(s.available)} available, you can claim up to <strong>{num(s.maxClaim)}</strong>
                  {user && <ClaimForm request={o} source={s} onClaimed={setFlash} onChanged={reload} />}
                </li>
              ))}
            </ul>
            {!user && <Link className="btn btn-primary" to="/signin?next=/volunteer">Sign in to claim</Link>}
          </article>
        ))}
      </div>
    </>
  );
}