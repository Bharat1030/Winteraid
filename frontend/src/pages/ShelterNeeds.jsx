import { useState } from 'react';
import { DemoBadge, Empty, ErrorBox, ItemFilter, Loading, Progress, UrgencyBadge } from '../components/ui';
import { useApi } from '../hooks';
import { FULFILLMENT_LABEL, itemLabel, num } from '../format';

export default function ShelterNeeds() {
  const [item, setItem] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const qs = [item && `itemType=${encodeURIComponent(item)}`, openOnly && 'openOnly=true'].filter(Boolean).join('&');
  const { data, loading, error, reload } = useApi(`/shelter-requests${qs ? `?${qs}` : ''}`, { refreshMs: 30000 });

  return (
    <>
      <h1>Shelter needs</h1>
      <p className="muted">What shelters have asked for, and how much is already covered.</p>
      <div className="toolbar">
        <ItemFilter value={item} onChange={setItem} />
        <label className="check">
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
          Only requests that still need supplies
        </label>
      </div>

      {loading && !data && <Loading />}
      {error && !data && <ErrorBox error={error} onRetry={reload} />}
      {data && data.length === 0 && (
        <Empty title="No shelter requests found">Shelter representatives can post a request after signing in.</Empty>
      )}
      <div className="card-grid">
        {(data || []).map((r) => (
          <article className="card" key={r.requestId}>
            <header className="card-head">
              <h2>{r.shelterName}</h2>
              <DemoBadge name={r.shelterName} />
            </header>
            <p className="muted">📍 {r.area ?? 'Area not provided'}</p>
            <p className="row-gap">
              <UrgencyBadge urgency={r.urgency} />
              <span className="badge badge-ice">{FULFILLMENT_LABEL[r.fulfillment]}</span>
              {r.status === 'CLOSED' && <span className="badge badge-warn">Closed</span>}
            </p>
            <p><strong>{num(r.quantityNeeded)}</strong> × {itemLabel(r.itemType)} requested</p>
            <Progress label={`${itemLabel(r.itemType)} coverage for ${r.shelterName}`}
                      max={r.quantityNeeded} allocated={r.quantityAllocated} delivered={r.quantityDelivered} />
          </article>
        ))}
      </div>
    </>
  );
}