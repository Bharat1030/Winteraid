import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { Loading } from './ui';

// UI convenience only. The backend enforces every permission.
export default function RequireAuth({ roles, children }) {
  const { user, loading, hasRole } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (roles && !hasRole(...roles)) {
    return (
      <section>
        <h1>Not available</h1>
        <p className="muted">Your account does not have access to this page.</p>
      </section>
    );
  }
  return children;
}