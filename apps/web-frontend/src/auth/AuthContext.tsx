import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { endpoints } from '../api/endpoints';
import { setUnauthorizedHandler } from '../api/http';
import { clearSession, getSession, setSession, updateSessionMember, type StoredSession } from '../api/session-store';
import { memberSocket } from '../api/memberSocket';
import { setObservabilityUser } from '../observability';

interface AuthContextValue {
  session: StoredSession | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  /** Updates the signed-in name shown in the header after a profile edit. */
  renameMember: (firstName: string, lastName: string) => void;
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

  const renameMember = useCallback((firstName: string, lastName: string) => {
    const updated = updateSessionMember({ firstName, lastName });
    if (updated) setCurrent(updated);
  }, []);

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
    () => ({ session, token: session?.accessToken ?? null, login, logout, renameMember }),
    [session, login, logout, renameMember],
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
