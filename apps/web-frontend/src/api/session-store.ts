import type { LoginResponse } from './types';

const STORAGE_KEY = 'hw.session';

export interface StoredSession {
  accessToken: string;
  expiresAt: number;
  /** The username the member signed in with (their email); kept for RUM and logs. */
  member: LoginResponse['member'] & { email?: string };
}

let current: StoredSession | null = null;
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredSession;
    if (parsed.expiresAt > Date.now()) current = parsed;
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    window.sessionStorage.removeItem(STORAGE_KEY);
  }
}

export function getSession(): StoredSession | null {
  load();
  if (current && current.expiresAt <= Date.now()) {
    clearSession();
  }
  return current;
}

export function getToken(): string | null {
  return getSession()?.accessToken ?? null;
}

export function setSession(login: LoginResponse, email?: string): StoredSession {
  const session: StoredSession = {
    accessToken: login.accessToken,
    expiresAt: Date.now() + login.expiresIn * 1000,
    member: email ? { ...login.member, email } : login.member,
  };
  current = session;
  loaded = true;
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  return session;
}

/** Keeps the header name in step after a profile edit; the token itself is unchanged. */
export function updateSessionMember(member: Partial<StoredSession['member']>): StoredSession | null {
  const session = getSession();
  if (!session) return null;
  current = { ...session, member: { ...session.member, ...member } };
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  return current;
}

export function clearSession(): void {
  current = null;
  loaded = true;
  window.sessionStorage.removeItem(STORAGE_KEY);
}
