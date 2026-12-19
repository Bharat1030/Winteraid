import { Link } from 'react-router-dom';
import { StatCard } from '../components/ui';
import { useApi } from '../hooks';
import { num } from '../format';

export default function Home() {
  const { data: s } = useApi('/stats', { refreshMs: 30000 });

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Blanket Run</p>
        <h1>Get warm supplies from where they are to where they are needed.</h1>
        <p className="lead">
          WinterAid connects collection points, volunteers and shelters in real time, and makes
          sure the same blanket is never promised twice.
        </p>
        <div className="actions">
          <Link className="btn btn-primary" to="/volunteer">Find a pickup to help with</Link>
          <Link className="btn btn-ghost" to="/dashboard">See live numbers</Link>
        </div>
      </section>

      <section aria-labelledby="live-h">
        <h2 id="live-h">Live right now</h2>
        <div className="stat-grid">
          <StatCard label="Items available" value={s ? num(s.totals.available) : '–'} />
          <StatCard label="Still needed by shelters" value={s ? num(s.totals.outstanding) : '–'} />
          <StatCard label="Delivered so far" value={s ? num(s.totals.delivered) : '–'} />
          <StatCard label="Pickups in progress" value={s ? num(s.pickups.active) : '–'} />
        </div>
      </section>

      <section aria-labelledby="how-h">
        <h2 id="how-h">How it works</h2>
        <div className="card-grid">
          <article className="card">
            <h3>1. Collect</h3>
            <p>Collection points list the blankets, jackets and other supplies they have in stock.</p>
          </article>
          <article className="card">
            <h3>2. Coordinate</h3>
            <p>Shelters post what they need. Volunteers claim a quantity, and stock and needs update together.</p>
          </article>
          <article className="card">
            <h3>3. Deliver</h3>
            <p>Volunteers track each pickup to delivery. Nothing can be over-claimed, even when two people tap at once.</p>
          </article>
        </div>
      </section>
    </>
  );
}