import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ProfilePage } from './ProfilePage';
import { MEMBER, jsonResponse, renderWithProviders } from '../test/utils';
import { getSession } from '../api/session-store';

type Call = { url: string; method: string; body: unknown };

function stubApi(overrides: (call: Call) => Response | undefined = () => undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const custom = overrides(call);
      if (custom) return custom;
      if (url === '/api/v1/members/me' && call.method === 'GET') return jsonResponse(MEMBER);
      return jsonResponse({ error: { code: 'not_found', message: 'nope' } }, 404);
    }),
  );
  return calls;
}

describe('ProfilePage', () => {
  it('edits the profile and updates the signed-in name', async () => {
    const calls = stubApi((call) =>
      call.method === 'PUT' ? jsonResponse({ ...MEMBER, ...(call.body as object) }) : undefined,
    );
    renderWithProviders(<ProfilePage />, { authenticated: true });

    await userEvent.click(await screen.findByRole('button', { name: 'Edit profile' }));
    const first = screen.getByLabelText('First name');
    await userEvent.clear(first);
    await userEvent.type(first, 'Alexis');
    await userEvent.type(screen.getByLabelText('Phone (optional)'), '763-555-0142');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByText('Your profile was updated.')).toBeInTheDocument();
    expect(screen.getByText('Alexis Rivera')).toBeInTheDocument();
    expect(screen.getByText('763-555-0142')).toBeInTheDocument();
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.url).toBe('/api/v1/members/me');
    expect(put?.body).toEqual({ firstName: 'Alexis', lastName: 'Rivera', email: MEMBER.email, zip: '55374', phone: '763-555-0142' });
    expect(getSession()?.member.firstName).toBe('Alexis');
  });

  it('checks the profile fields before saving', async () => {
    const calls = stubApi();
    renderWithProviders(<ProfilePage />, { authenticated: true });

    await userEvent.click(await screen.findByRole('button', { name: 'Edit profile' }));
    await userEvent.clear(screen.getByLabelText('ZIP code'));
    await userEvent.type(screen.getByLabelText('ZIP code'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(screen.getByText('ZIP code must be 5 digits')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('shows a conflict when the email belongs to another account', async () => {
    stubApi((call) =>
      call.method === 'PUT' ? jsonResponse({ error: { code: 'conflict', message: 'That email is already used by another account.' } }, 409) : undefined,
    );
    renderWithProviders(<ProfilePage />, { authenticated: true });

    await userEvent.click(await screen.findByRole('button', { name: 'Edit profile' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('already used by another account');
  });

  it('changes the password through the Auth API', async () => {
    const calls = stubApi((call) => (call.url === '/api/v1/auth/password' ? new Response(null, { status: 204 }) : undefined));
    renderWithProviders(<ProfilePage />, { authenticated: true });

    await userEvent.type(await screen.findByLabelText('Current password'), 'Demo1234!');
    await userEvent.type(screen.getByLabelText('New password'), 'Brand-New-Pass-1');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Brand-New-Pass-1');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByText(/Your password was changed/)).toBeInTheDocument();
    const post = calls.find((c) => c.url === '/api/v1/auth/password');
    expect(post?.method).toBe('POST');
    expect(post?.body).toEqual({ currentPassword: 'Demo1234!', newPassword: 'Brand-New-Pass-1' });
    await waitFor(() => expect(screen.getByLabelText('Current password')).toHaveValue(''));
  });

  it('rejects mismatched or reused passwords without calling the API', async () => {
    const calls = stubApi();
    renderWithProviders(<ProfilePage />, { authenticated: true });

    await userEvent.type(await screen.findByLabelText('Current password'), 'Demo1234!');
    await userEvent.type(screen.getByLabelText('New password'), 'Demo1234!');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Different1!');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(screen.getByText('Choose a password you are not using now')).toBeInTheDocument();
    expect(screen.getByText('Passwords must match')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/v1/auth/password')).toBe(false);
  });

  it('shows the API message when the current password is wrong', async () => {
    stubApi((call) =>
      call.url === '/api/v1/auth/password' ? jsonResponse({ error: { code: 'forbidden', message: 'Current password is incorrect.' } }, 403) : undefined,
    );
    renderWithProviders(<ProfilePage />, { authenticated: true });

    await userEvent.type(await screen.findByLabelText('Current password'), 'wrong-one');
    await userEvent.type(screen.getByLabelText('New password'), 'Brand-New-Pass-1');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'Brand-New-Pass-1');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect.');
  });
});
