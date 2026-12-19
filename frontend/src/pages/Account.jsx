import { Link } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { Loading } from '../components/ui';

const ROLE_INFO = {
  volunteer: 'Claim pickups and track your deliveries.',
  'collection-manager': 'Register collection points and manage their stock.',
  'shelter-rep': 'Post and update your shelter\'s supply requests.',
  admin: 'Monitor everything and resolve pickup issues.',
};

export default function Account() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;

  if (!user) {
    return (
      <section>
        <h1>Account</h1>
        <p>You are browsing as a guest. Public pages work without an account; sign in to claim pickups or manage records.</p>
        <Link className="btn btn-primary" to="/signin?next=/account">Sign in</Link>
      </section>
    );
  }

  return (
    <section>
      <h1>Hello, {user.name}</h1>
      <p className="muted">Your permissions are decided on the server from your account, not from this page.</p>
      <h2>Your roles</h2>
      <ul className="plain">
        {user.roles.map((r) => (
          <li key={r}><span className="badge badge-ice">{r}</span> {ROLE_INFO[r]}</li>
        ))}
      </ul>
    </section>
  );
}