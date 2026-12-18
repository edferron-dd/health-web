import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegisterPage } from './RegisterPage';
import { jsonResponse, renderWithProviders } from '../test/utils';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RegisterPage', () => {
  it('shows inline errors and does not call the API for invalid input', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<RegisterPage />, { route: '/register' });

    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('First name is required')).toBeInTheDocument();
    expect(screen.getByText('Email is required')).toBeInTheDocument();
    expect(screen.getByLabelText('First name')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('First name')).toHaveAccessibleDescription('First name is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits valid data and navigates to login with the member number', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ memberId: 2, memberNumber: 'HW100000002', email: 'new@example.com' }, 201));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<RegisterPage />, { route: '/register' });

    await userEvent.type(screen.getByLabelText('First name'), 'Sam');
    await userEvent.type(screen.getByLabelText('Last name'), 'Lee');
    await userEvent.type(screen.getByLabelText('Email'), 'new@example.com');
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1990-01-31' } });
    await userEvent.type(screen.getByLabelText('ZIP code'), '55374');
    await userEvent.type(screen.getByLabelText('Password'), 'longenough');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'longenough');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/register',
      expect.objectContaining({ method: 'POST' }),
    );
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toMatchObject({ email: 'new@example.com', zip: '55374', dob: '1990-01-31' });
    expect(body).not.toHaveProperty('confirmPassword');
  });

  it('shows a conflict message on the email field for duplicate accounts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: { code: 'conflict', message: 'Email already registered' } }, 409)),
    );
    renderWithProviders(<RegisterPage />, { route: '/register' });

    await userEvent.type(screen.getByLabelText('First name'), 'Sam');
    await userEvent.type(screen.getByLabelText('Last name'), 'Lee');
    await userEvent.type(screen.getByLabelText('Email'), 'dupe@example.com');
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: '1990-01-31' } });
    await userEvent.type(screen.getByLabelText('ZIP code'), '55374');
    await userEvent.type(screen.getByLabelText('Password'), 'longenough');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'longenough');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(screen.getByText('An account with this email already exists')).toBeInTheDocument(),
    );
  });
});
