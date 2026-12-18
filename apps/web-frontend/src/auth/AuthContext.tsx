import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { endpoints } from '../api/endpoints';
import { setUnauthorizedHandler } from '../api/http';
import { clearSession, getSession, setSession, type StoredSession } from '../api/session-store';
import { memberSocket } from '../api/memberSocket';
import { setObservabilityUser } from '../observability';

interface AuthContextValue {
  session: StoredSession | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setCurrent] = useState<StoredSession | null>(() => getSession());
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const logout = useCallback(() => {
    clearSession();
    setCurrent(null);
    setObservabilityUser(null);
    queryClient.clear();
    // The socket carries the old token on in-flight frames; drop it so the next member reconnects clean.
    memberSocket.close();
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string) => {
      const response = await endpoints.login(email, password);
      const stored = setSession(response);
      queryClient.clear();
      setObservabilityUser(stored.member.memberId);
      setCurrent(stored);
    },
    [queryClient],
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      const from = window.location.pathname + window.location.search;
      logout();
      navigate('/login', { replace: true, state: { from, reason: 'expired' } });
    });
    return () => setUnauthorizedHandler(null);
  }, [logout, navigate]);

  useEffect(() => {
    if (session) setObservabilityUser(session.member.memberId);
  }, [session]);

  const value = useMemo<AuthContextValue>(
    () => ({ session, token: session?.accessToken ?? null, login, logout }),
    [session, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const location = useLocation();
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}
