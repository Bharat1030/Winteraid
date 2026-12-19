import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  confirmSignUp, fetchAuthSession, resendSignUpCode, signIn, signOut, signUp,
} from 'aws-amplify/auth';
import { api } from './api';
import { configured } from './config';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null); // { userId, name, roles } from GET /me
  const [loading, setLoading] = useState(configured);

  const refresh = useCallback(async () => {
    try {
      const session = await fetchAuthSession();
      if (!session.tokens?.idToken) { setUser(null); return null; }
      const { data } = await api.get('/me', { auth: true });
      setUser(data);
      return data;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (configured) refresh(); }, [refresh]);

  const value = useMemo(() => ({
    user,
    loading,
    isAdmin: Boolean(user?.roles.includes('admin')),
    // NOTE: for showing/hiding UI only. The backend enforces every permission.
    hasRole: (...roles) => Boolean(user && (user.roles.includes('admin') || roles.some((r) => user.roles.includes(r)))),
    async login(email, password) {
      await signOut().catch(() => {});
      const res = await signIn({ username: email.trim().toLowerCase(), password });
      if (res.nextStep?.signInStep === 'CONFIRM_SIGN_UP') return { needsConfirm: true };
      if (!res.isSignedIn) return { error: 'Additional sign-in steps are required for this account.' };
      const me = await refresh();
      return me ? { ok: true } : { error: 'Signed in, but the server did not accept the session. Please try again.' };
    },
    async register({ name, email, password }) {
      await signUp({
        username: email.trim().toLowerCase(),
        password,
        options: { userAttributes: { email: email.trim().toLowerCase(), name: name.trim() } },
      });
    },
    async confirm(email, code) {
      await confirmSignUp({ username: email.trim().toLowerCase(), confirmationCode: code.trim() });
    },
    async resend(email) {
      await resendSignUpCode({ username: email.trim().toLowerCase() });
    },
    async logout() {
      await signOut().catch(() => {});
      setUser(null);
    },
  }), [user, loading, refresh]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}