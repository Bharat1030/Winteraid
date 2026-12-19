import { useApi } from '../hooks';

function Block({ title, name, res }) {
  if (res.loading && !res.data) return <p className="muted">Loading {title.toLowerCase()}…</p>;
  if (res.error) {
    return <p className="muted">{title}: details are no longer available (access ends with the pickup).</p>;
  }
  const d = res.data;
  const phone = d.contactPhone ? d.contactPhone.replace(/[^\d+]/g, '') : '';
  return (
    <div>
      <h3>{title}</h3>
      <p><strong>{d[name]}</strong>, {d.area}</p>
      <p>{d.address}</p>
      {d.contactName && <p>Contact: {d.contactName}</p>}
      {d.contactPhone && <p>Phone: <a href={`tel:${phone}`}>{d.contactPhone}</a></p>}
      {d.notes && <p className="muted">Notes: {d.notes}</p>}
    </div>
  );
}

// Fetches the protected endpoints. The server only answers while the claim is active.
export default function PrivateDetails({ pointId, requestId }) {
  const point = useApi(`/collection-points/${pointId}/private`, { auth: true });
  const shelter = useApi(`/shelter-requests/${requestId}/private`, { auth: true });
  return (
    <div className="details-box">
      <Block title="Pick up from" name="name" res={point} />
      <Block title="Deliver to" name="shelterName" res={shelter} />
    </div>
  );
}   