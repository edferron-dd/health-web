import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { endpoints } from '../api/endpoints';
import { setUnauthorizedHandler } from '../api/http';
import { clearSession, getSession, setSession, updateSessionMember, type StoredSession } from '../api/session-store';
import { memberSocket } from '../api/memberSocket';
import { ApiError } from '../api/http';
import { logLogin, setObservabilityUser, type ObservabilityUser } from '../observability';
import { setFeatureFlagUser } from '../flags';

function observabilityUser(session: StoredSession): ObservabilityUser {
  const { memberId, firstName, lastName, email } = session.member;
  return {
    memberId,
    firstName,
    lastName,
    email: email ?? `member-${memberId}`,
  };
}

interface AuthContextValue {
  session: StoredSession | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  /** Updates the signed-in name (and username) after a profile edit. */
  renameMember: (firstName: string, lastName: string, email?: string) => void;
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
    void setFeatureFlagUser(null);
    queryClient.clear();
    // The socket carries the old token on in-flight frames; drop it so the next member reconnects clean.
    memberSocket.close();
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string) => {
      const username = email.trim().toLowerCase();
      logLogin('attempt', username);
      let response;
      try {
        response = await endpoints.login(email, password);
      } catch (error) {
        logLogin('failure', username, {
          http: {
            status_code: error instanceof ApiError ? error.status : null,
          },
          error: {
            message: error instanceof Error ? error.message : String(error),
          },
        });
        throw error;
      }
      const stored = setSession(response, username);
      queryClient.clear();
      // Sets the RUM user (id, name, email, username) before the success log, so that log carries it.
      setObservabilityUser(observabilityUser(stored));
      // Re-evaluates flags for this member before the app renders their pages.
      await setFeatureFlagUser({ memberId: stored.member.memberId, email: username });
      logLogin('success', username, { member_id: stored.member.memberId });
      setCurrent(stored);
    },
    [queryClient],
  );

  const renameMember = useCallback((firstName: string, lastName: string, email?: string) => {
    const updated = updateSessionMember(email ? { firstName, lastName, email } : { firstName, lastName });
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
    if (session) setObservabilityUser(observabilityUser(session));
  }, [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      token: session?.accessToken ?? null,
      login,
      logout,
      renameMember,
    }),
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
