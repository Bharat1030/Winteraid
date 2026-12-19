import { Route, Routes } from 'react-router-dom';
import { AuthProvider } from './AuthContext';
import { configured } from './config';
import Layout from './components/Layout';
import RequireAuth from './components/RequireAuth';
import Home from './pages/Home';
import Dashboard from './pages/Dashboard';
import CollectionPoints from './pages/CollectionPoints';
import ShelterNeeds from './pages/ShelterNeeds';
import Opportunities from './pages/Opportunities';
import MyPickups from './pages/MyPickups';
import Admin from './pages/Admin';
import SignIn from './pages/SignIn';
import Account from './pages/Account';
import NotFound from './pages/NotFound';
import Manage from './pages/Manage';

export default function App() {
  if (!configured) {
    return (
      <main className="container main">
        <h1>WinterAid is not configured</h1>
        <p>Create <code>frontend/.env.local</code> with <code>VITE_API_URL</code>,{' '}
          <code>VITE_USER_POOL_ID</code> and <code>VITE_USER_POOL_CLIENT_ID</code>, then restart the dev server.</p>
      </main>
    );
  }
  return (
    <AuthProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="collection-points" element={<CollectionPoints />} />
          <Route path="shelter-needs" element={<ShelterNeeds />} />
          <Route path="volunteer" element={<Opportunities />} />
          <Route path="my-pickups" element={<RequireAuth><MyPickups /></RequireAuth>} />
          <Route path="manage" element={<RequireAuth roles={['collection-manager', 'shelter-rep']}><Manage /></RequireAuth>} />
          <Route path="admin" element={<RequireAuth roles={['admin']}><Admin /></RequireAuth>} />
          <Route path="signin" element={<SignIn />} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}