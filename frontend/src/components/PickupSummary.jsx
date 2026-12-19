import { PickupBadge } from './ui';
import { fmtDate, itemLabel, num } from '../format';

const place = (x, fallback, key) => (x ? `${x[key]} (${x.area ?? 'area not provided'})` : fallback);

export default function PickupSummary({ pickup, names }) {
  return (
    <>
      <header className="card-head">
        <h2>{num(pickup.quantity)} × {itemLabel(pickup.itemType)}</h2>
        <PickupBadge status={pickup.status} />
      </header>
      <p className="muted">
        From: {place(names.p[pickup.pointId], 'a collection point', 'name')}
        <br />
        To: {place(names.r[pickup.requestId], 'a shelter', 'shelterName')}
      </p>
      <p className="muted small">
        Claimed {fmtDate(pickup.createdAt)} · Updated {fmtDate(pickup.updatedAt)}
        {pickup.volunteerName ? ` · Volunteer: ${pickup.volunteerName}` : ''}
      </p>
    </>
  );
}