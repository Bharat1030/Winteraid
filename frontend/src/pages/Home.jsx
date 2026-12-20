
import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { num } from '../format';

const steps = [
  {
    number: '01',
    icon: '🧤',
    title: 'Find what is available',
    description:
      'Explore nearby collection points and discover blankets, jackets and other winter essentials ready to help.',
  },
  {
    number: '02',
    icon: '🤝',
    title: 'Connect with a shelter',
    description:
      'See what shelters need and claim only the supplies that are still available.',
  },
  {
    number: '03',
    icon: '❤️',
    title: 'Make a real difference',
    description:
      'Collect the supplies, deliver them safely and follow your contribution until it reaches someone.',
  },
];

export default function Home() {
  const { data: s } = useApi('/stats', { refreshMs: 30000 });

  const stats = [
    {
      icon: '🧣',
      label: 'Supplies available',
      value: s ? num(s.totals.available) : '–',
      note: 'Ready to be collected',
    },
    {
      icon: '🏠',
      label: 'Shelter needs',
      value: s ? num(s.totals.outstanding) : '–',
      note: 'Still waiting for support',
    },
    {
      icon: '💛',
      label: 'Items delivered',
      value: s ? num(s.totals.delivered) : '–',
      note: 'Help already reaching people',
    },
    {
      icon: '🚚',
      label: 'Active pickups',
      value: s ? num(s.pickups.active) : '–',
      note: 'Volunteers making it happen',
    },
  ];

  return (
    <div className="home-page">
      <section className="home-hero">
        <div className="home-hero-content">
          <span className="home-pill">
            ❄️ A little warmth can change everything
          </span>

          <h1>
            Together, we can make
            <span> winter warmer.</span>
          </h1>

          <p className="home-hero-description">
            A warm blanket. A helping hand. A little kindness.
            WinterAid brings people, volunteers and shelters together
            so essential winter supplies reach those who need them.
          </p>

          <div className="home-actions">
            <Link to="/volunteer" className="home-btn home-btn-primary">
              Become a volunteer <span>→</span>
            </Link>

            <Link to="/collection-points" className="home-btn home-btn-secondary">
              Explore supplies
            </Link>
          </div>

          <div className="home-trust">
            <span>✓</span>
            Every contribution matters
            <span className="home-trust-dot">•</span>
            Every delivery counts
          </div>
        </div>

        <div className="home-hero-art" aria-label="Illustration of winter relief supplies">
          <div className="home-art-glow" />
          <div className="home-snow snow-one">✳</div>
          <div className="home-snow snow-two">❄</div>
          <div className="home-snow snow-three">✳</div>

          <div className="home-package">
            <div className="home-package-top">A LITTLE WARMTH</div>
            <div className="home-package-emoji">🧣</div>
            <div className="home-package-bottom">SHARE KINDNESS</div>
          </div>

          <div className="home-floating-note">
            <span>💙</span>
            <div>
              <strong>Give warmth</strong>
              <small>Spread hope</small>
            </div>
          </div>
        </div>
      </section>

      <section className="home-impact" aria-labelledby="impact-heading">
        <div className="home-section-heading">
          <span className="home-kicker">OUR COMMUNITY IMPACT</span>
          <h2 id="impact-heading">Small acts. Meaningful impact.</h2>
          <p>Every number represents an opportunity to help someone stay warm.</p>
        </div>

        <div className="home-stats">
          {stats.map((stat) => (
            <article className="home-stat-card" key={stat.label}>
              <div className="home-stat-icon">{stat.icon}</div>
              <div className="home-stat-value">{stat.value}</div>
              <h3>{stat.label}</h3>
              <p>{stat.note}</p>
            </article>
          ))}
        </div>

        <div className="home-stats-link">
          <Link to="/dashboard">View community dashboard →</Link>
        </div>
      </section>

      <section className="home-how">
        <div className="home-section-heading">
          <span className="home-kicker">HOW WINTERAID WORKS</span>
          <h2>Helping is easier when we work together.</h2>
          <p>Three simple steps can turn available supplies into real support.</p>
        </div>

        <div className="home-steps">
          {steps.map((step) => (
            <article className="home-step-card" key={step.number}>
              <div className="home-step-top">
                <span className="home-step-icon">{step.icon}</span>
                <span className="home-step-number">{step.number}</span>
              </div>
              <h3>{step.title}</h3>
              <p>{step.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="home-cta">
        <div>
          <span className="home-kicker">BE PART OF SOMETHING GOOD</span>
          <h2>Someone out there needs a little warmth.</h2>
          <p>
            You do not need to do something big. Start with one small act
            of kindness and help make this winter a little easier.
          </p>
        </div>

        <Link to="/volunteer" className="home-btn home-btn-light">
          Help someone today <span>→</span>
        </Link>
      </section>
    </div>
  );
}
