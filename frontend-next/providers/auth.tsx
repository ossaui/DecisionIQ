'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { api, setAccessToken, ApiError, type Account } from '@/lib/api/client';

type AuthContextValue = {
  user: Account | null;
  loading: boolean;
  authenticate: (email: string, password: string, register: boolean) => Promise<void>;
  logout: () => Promise<void>;
};
const AuthContext = createContext<AuthContextValue | null>(null);
const TOKEN_KEY = 'diq_session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const clear = useCallback(() => {
    setAccessToken(null);
    try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
    setUser(null);
  }, []);

  useEffect(() => {
    let active = true;
    const expired = () => { clear(); setLoading(false); };
    window.addEventListener('diq-session-expired', expired);
    const restore = async () => {
      try {
        const token = sessionStorage.getItem(TOKEN_KEY);
        if (token) {
          setAccessToken(token);
          const account = await api.me();
          if (active) setUser(account);
        }
      } catch (err) {
        if (active) {
          clear();
        }
      } finally { if (active) setLoading(false); }
    };
    void restore();
    return () => { active = false; window.removeEventListener('diq-session-expired', expired); };
  }, [clear]);

  const authenticate = async (email: string, password: string, register: boolean) => {
    const result = await (register ? api.register(email, password) : api.login(email, password));
    setAccessToken(result.access_token);
    try { sessionStorage.setItem(TOKEN_KEY, result.access_token); } catch { /* in-memory session still works */ }
    setUser(result.user);
  };

  const logout = async () => {
    // On network failure do not silently claim that the server-side session was revoked.
    try { await api.logout(); } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) throw err;
    }
    setAccessToken(null);
    try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
    // A full navigation clears private React Query state and avoids the auth gate
    // racing with the logout redirect while the personal page is still mounted.
    window.location.replace('/overview/');
  };

  return <AuthContext.Provider value={{ user, loading, authenticate, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider is missing.');
  return value;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => { if (!loading && !user) router.replace('/auth/'); }, [user, loading, router]);
  if (!user) return <div className="diq-card text-body-md" role="status">{loading ? 'Checking your session…' : 'Opening sign in…'}</div>;
  return <>{children}</>;
}
