import { Empty, ErrorBox, Loading, StatCard } from '../components/ui';
import { useApi } from '../hooks';
import { itemLabel, num, pct } from '../format';

export default function Dashboard() {
  const { data: s, loading, error, reload } = useApi('/stats', { refreshMs: 30000 });

  if (loading && !s) return <Loading />;
  if (error && !s) return <ErrorBox error={error} onRetry={reload} />;

  const t = s.totals;
  const rows = Object.entries(s.byItemType).sort(([a], [b]) => a.localeCompare(b));

  return (
    <>
      <h1>Dashboard</h1>
      <p className="muted">Live numbers across all collection points and shelters. Refreshes every 30 seconds.</p>

      <div className="stat-grid">
        <StatCard label="Items available" value={num(t.available)} hint={`${num(s.collectionPoints)} collection points`} />
        <StatCard label="Total shelter requirements" value={num(t.needed)} hint={`${num(s.activeShelterRequests)} active requests`} />
        <StatCard label="Allocated to pickups" value={num(t.allocated)} hint="Includes delivered items" />
        <StatCard label="Active pickups" value={num(s.pickups.active)} />
        <StatCard label="Completed deliveries" value={num(s.pickups.completed)} hint={`${num(t.delivered)} items delivered`} />
        <StatCard label="Unfulfilled requirements" value={num(t.outstanding)} />
      </div>

      <h2>By item type</h2>
      {rows.length === 0 ? (
        <Empty title="No data yet">Supplies and requests will appear here as soon as they are registered.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Supplies and needs by item type</caption>
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" className="num">Available</th>
                <th scope="col" className="num">Still needed</th>
                <th scope="col" className="num">Allocated</th>
                <th scope="col" className="num">Delivered</th>
                <th scope="col">Stock covers need</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([type, v]) => (
                <tr key={type}>
                  <th scope="row">{itemLabel(type)}</th>
                  <td className="num">{num(v.available)}</td>
                  <td className="num">{num(v.outstanding)}</td>
                  <td className="num">{num(v.allocated)}</td>
                  <td className="num">{num(v.delivered)}</td>
                  <td>{v.outstanding > 0 ? `${pct(v.available, v.outstanding)}%` : 'No open need'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Pickup outcomes</h2>
      <div className="stat-grid">
        <StatCard label="Delivered" value={num(s.pickups.completed)} />
        <StatCard label="Cancelled before pickup" value={num(s.pickups.cancelled)} />
        <StatCard label="Issues reported" value={num(s.pickups.issues)} />
        <StatCard label="Returned or lost" value={num(s.pickups.returned + s.pickups.lost)} />
      </div>
    </>
  );
}