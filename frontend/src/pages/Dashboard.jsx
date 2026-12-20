
import { Empty, ErrorBox, Loading, StatCard } from '../components/ui';
import { useApi } from '../hooks';
import { itemLabel, num, pct } from '../format';

export default function Dashboard() {
  const { data: s, loading, error, reload } = useApi('/stats', {
    refreshMs: 30000
  });

  if (loading && !s) return <Loading />;
  if (error && !s) return <ErrorBox error={error} onRetry={reload} />;

  const t = s.totals;
  const rows = Object.entries(s.byItemType).sort(([a], [b]) =>
    a.localeCompare(b)
  );

  return (
    <div className="winter-dashboard">

      <section className="dashboard-heading">
        <div>
          <span className="dashboard-kicker">❄ WINTERAID IMPACT CENTER</span>
          <h1>Your Impact Dashboard</h1>
          <p>
            Every blanket, every supply, every delivery makes a difference.
            Track the impact of our community.
          </p>
        </div>

        <div className="dashboard-live">
          <span className="live-dot"></span>
          Live updates · 30 seconds
        </div>
      </section>

      <section className="dashboard-section">
        <div className="dashboard-section-title">
          <div>
            <h2>Community impact</h2>
            <p>Overview of supplies and shelter requirements</p>
          </div>
        </div>

        <div className="stat-grid winter-stat-grid">
          <StatCard
            label="Items available"
            value={num(t.available)}
            hint={`${num(s.collectionPoints)} collection points`}
          />
          <StatCard
            label="Shelter requirements"
            value={num(t.needed)}
            hint={`${num(s.activeShelterRequests)} active requests`}
          />
          <StatCard
            label="Allocated to pickups"
            value={num(t.allocated)}
            hint="Includes delivered items"
          />
          <StatCard
            label="Active pickups"
            value={num(s.pickups.active)}
          />
          <StatCard
            label="Completed deliveries"
            value={num(s.pickups.completed)}
            hint={`${num(t.delivered)} items delivered`}
          />
          <StatCard
            label="Unfulfilled requirements"
            value={num(t.outstanding)}
          />
        </div>
      </section>

      <section className="dashboard-section">
        <div className="dashboard-section-title">
          <div>
            <h2>Supplies by item type</h2>
            <p>See how available stock compares with current needs.</p>
          </div>
        </div>

        {rows.length === 0 ? (
          <Empty title="No data yet">
            Supplies and requests will appear here as soon as they are registered.
          </Empty>
        ) : (
          <div className="table-wrap winter-table-wrap">
            <table className="table winter-table">
              <caption className="sr-only">
                Supplies and needs by item type
              </caption>
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col" className="num">Available</th>
                  <th scope="col" className="num">Still needed</th>
                  <th scope="col" className="num">Allocated</th>
                  <th scope="col" className="num">Delivered</th>
                  <th scope="col">Stock coverage</th>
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
                    <td>
                      <span className="coverage-value">
                        {v.outstanding > 0
                          ? `${pct(v.available, v.outstanding)}%`
                          : 'No open need'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="dashboard-section">
        <div className="dashboard-section-title">
          <div>
            <h2>Pickup outcomes</h2>
            <p>Every completed pickup brings warmth closer to someone.</p>
          </div>
        </div>

        <div className="stat-grid winter-stat-grid">
          <StatCard label="Delivered" value={num(s.pickups.completed)} />
          <StatCard label="Cancelled before pickup" value={num(s.pickups.cancelled)} />
          <StatCard label="Issues reported" value={num(s.pickups.issues)} />
          <StatCard
            label="Returned or lost"
            value={num(s.pickups.returned + s.pickups.lost)}
          />
        </div>
      </section>

      <div className="dashboard-bottom-note">
        <span>❤️</span>
        <p>Together, we can make winter warmer. Thank you for being part of it.</p>
      </div>

    </div>
  );
}
