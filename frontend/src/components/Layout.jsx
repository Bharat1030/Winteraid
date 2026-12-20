
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';

const NAV = [
  ['/dashboard', 'Dashboard'],
  ['/collection-points', 'Collection points'],
  ['/shelter-needs', 'Shelter needs'],
  ['/volunteer', 'Volunteer'],
];

export default function Layout() {
  const { user, isAdmin, hasRole, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>

      <header className="site-header winter-header">
        <div className="container header-row">

          <Link to="/" className="brand winter-brand" aria-label="WinterAid home">
            <span className="brand-icon" aria-hidden="true">❄</span>
            <span>Winter<span className="brand-accent">Aid</span></span>
          </Link>

          <button
            className="nav-toggle winter-toggle"
            aria-expanded={open}
            aria-controls="site-nav"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? '✕ Close' : '☰ Menu'}
          </button>

          <nav
            id="site-nav"
            className={`winter-nav ${open ? 'open' : ''}`}
            aria-label="Main"
          >
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to}>{label}</NavLink>
            ))}

            {user && <NavLink to="/my-pickups">My pickups</NavLink>}

            {hasRole('collection-manager', 'shelter-rep') && (
              <NavLink to="/manage">Manage</NavLink>
            )}

            {isAdmin && <NavLink to="/admin">Admin</NavLink>}

            {user ? (
              <>
                <NavLink to="/account">Account</NavLink>
                <button
                  className="btn btn-ghost winter-signout"
                  onClick={async () => {
                    await logout();
                    navigate('/');
                  }}
                >
                  Sign out
                </button>
              </>
            ) : (
              <NavLink className="btn btn-primary winter-signin" to="/signin">
                Sign in
              </NavLink>
            )}
          </nav>
        </div>
      </header>

      <main id="main" className="container main" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="site-footer winter-footer">
        <div className="container">
          <p>
            <strong>❄ WinterAid</strong> · Blanket Run, built for AWS Winter Hacks.
            Public pages show general areas only. Addresses and contact details are shared
            only with owners, administrators and volunteers with an active pickup.
          </p>
        </div>
      </footer>
    </>
  );
}
