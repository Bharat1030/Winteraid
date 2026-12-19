import { useState } from 'react';
import { DemoBadge, Empty, ErrorBox, ItemFilter, Loading, Updated } from '../components/ui';
import { useApi } from '../hooks';
import { itemLabel, num } from '../format';

export default function CollectionPoints() {
  const [item, setItem] = useState('');
  const path = `/collection-points${item ? `?itemType=${encodeURIComponent(item)}` : ''}`;
  const { data, loading, error, reload } = useApi(path, { refreshMs: 30000 });

  return (
    <>
      <h1>Collection points</h1>
      <p className="muted">Places holding winter supplies. Only the general area is shown publicly.</p>
      <div className="toolbar"><ItemFilter value={item} onChange={setItem} /></div>

      {loading && !data && <Loading />}
      {error && !data && <ErrorBox error={error} onRetry={reload} />}
      {data && data.length === 0 && (
        <Empty title="No collection points found">
          {item ? 'Nothing in stock for this item right now.' : 'Collection managers can register a point after signing in.'}
        </Empty>
      )}
      <div className="card-grid">
        {(data || []).map((p) => (
          <article className="card" key={p.pointId}>
            <header className="card-head">
              <h2>{p.name}</h2>
              <DemoBadge name={p.name} />
            </header>
            <p className="muted">📍 {p.area ?? 'Area not provided'}</p>
            {p.inventory.length === 0 ? (
              <p className="muted">No stock listed.</p>
            ) : (
              <ul className="chips" aria-label="Stock available">
                {p.inventory.map((i) => (
                  <li key={i.itemType} className={i.quantityAvailable > 0 ? 'chip' : 'chip chip-off'}>
                    {itemLabel(i.itemType)} <strong>{num(i.quantityAvailable)}</strong>
                  </li>
                ))}
              </ul>
            )}
            <Updated at={p.updatedAt} />
          </article>
        ))}
      </div>
    </>
  );
}