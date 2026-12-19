import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { DemoBadge, Empty, ErrorBox, ItemFilter, Loading, UrgencyBadge } from '../components/ui';
import { useApi } from '../hooks';
import { itemLabel, num } from '../format';

export default function Opportunities() {
  const { user } = useAuth();
  const [item, setItem] = useState('');
  const path = `/opportunities${item ? `?itemType=${encodeURIComponent(item)}` : ''}`;
  const { data, loading, error, reload } = useApi(path, { refreshMs: 30000 });

  return (
    <>
      <h1>Volunteer opportunities</h1>
      <p className="muted">
        Open shelter needs that a collection point can supply right now. Browse freely; sign in to claim a pickup.
      </p>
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
            <p className="row-gap">
              <UrgencyBadge urgency={o.urgency} />
            </p>
            <p><strong>{num(o.quantityOutstanding)}</strong> × {itemLabel(o.itemType)} still needed</p>
            <h3>Pick up from</h3>
            <ul className="plain">
              {o.sources.map((s) => (
                <li key={s.pointId}>
                  <strong>{s.pointName}</strong> <span className="muted">· {s.pointArea ?? 'Area not provided'}</span>
                  <br />
                  {num(s.available)} available, you can claim up to <strong>{num(s.maxClaim)}</strong>
                </li>
              ))}
            </ul>
            {!user && (
              <Link className="btn btn-primary" to="/signin?next=/volunteer">Sign in to claim</Link>
            )}
          </article>
        ))}
      </div>
    </>
  );
}