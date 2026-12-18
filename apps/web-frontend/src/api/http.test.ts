import { describe, expect, it, vi, afterEach } from 'vitest';
import { ApiError, apiFetch, handleUnauthorized, setUnauthorizedHandler } from './http';
import { validateRegister, validateDob, validatePassword } from '../forms/validation';

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.unstubAllGlobals();
});

describe('apiFetch', () => {
  it('maps the contract error body onto ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: { code: 'conflict', message: 'Email already registered', traceId: '42' } }),
          { status: 409 },
        ),
      ),
    );
    const error = await apiFetch('/api/v1/auth/register', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'conflict', message: 'Email already registered', traceId: '42' });
  });

  it('returns undefined for 204 responses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    await expect(apiFetch('/api/v1/wellness/programs/1/enroll', { method: 'DELETE', token: 't' })).resolves.toBeUndefined();
  });

  it('calls the unauthorized handler only when a token was sent', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'x' } }), { status: 401 })),
    );

    await apiFetch('/api/v1/members/me', { token: 'expired' }).catch(() => undefined);
    expect(handler).toHaveBeenCalledTimes(1);

    await apiFetch('/api/v1/auth/login', { method: 'POST', body: {} }).catch(() => undefined);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('reports network failures as ApiError with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    const error = await apiFetch('/api/v1/members/me').catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: 'network_error' });
  });

  it('exposes handleUnauthorized to other transports', () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    handleUnauthorized();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('validation', () => {
  const valid = {
    email: 'new.member@example.com',
    password: 'longenough',
    confirmPassword: 'longenough',
    firstName: 'Sam',
    lastName: 'Lee',
    dob: '1990-01-31',
    zip: '55374',
  };
  const today = new Date('2026-12-17T12:00:00Z');

  it('accepts a complete, valid registration', () => {
    expect(validateRegister(valid, today)).toEqual({});
  });

  it('flags every invalid field at once', () => {
    const errors = validateRegister({ ...valid, email: 'nope', password: 'short', confirmPassword: 'other', zip: '5537', dob: '2099-01-01', firstName: ' ' }, today);
    expect(Object.keys(errors).sort()).toEqual(['confirmPassword', 'dob', 'email', 'firstName', 'password', 'zip']);
  });

  it('requires dates to be in the past', () => {
    expect(validateDob('2026-12-17', today)).toBe('Date of birth must be in the past');
    expect(validateDob('2026-12-16', today)).toBeUndefined();
  });

  it('enforces the password minimum length', () => {
    expect(validatePassword('1234567')).toBe('Password must be at least 8 characters');
    expect(validatePassword('12345678')).toBeUndefined();
  });
});
