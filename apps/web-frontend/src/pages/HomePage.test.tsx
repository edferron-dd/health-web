import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { HomePage } from './HomePage';
import { LoginPage } from './LoginPage';
import { MEMBER, TEST_TOKEN, jsonResponse } from '../test/utils';

function Destination() {
  const location = useLocation();
  return <p>Arrived at {location.pathname}</p>;
}

function renderApp() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input === '/api/v1/auth/login') {
        return jsonResponse({
          accessToken: TEST_TOKEN,
          tokenType: 'Bearer',
          expiresIn: 28800,
          member: { memberId: MEMBER.memberId, firstName: MEMBER.firstName, lastName: MEMBER.lastName },
        });
      }
      return jsonResponse({ error: { code: 'not_found', message: 'nope' } }, 404);
    }),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<Destination />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('HomePage highlight cards when signed out', () => {
  it.each([
    ['Care near you', '/find-care/medical'],
    ['Digital ID card', '/id-card'],
    ['Wellness rewards', '/wellness'],
  ])('%s sends the visitor to sign in, then on to %s', async (title, destination) => {
    renderApp();

    await userEvent.click(screen.getByRole('link', { name: new RegExp(title) }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText(`Sign in to continue to ${title}.`)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Email'), 'demo.member@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(`Arrived at ${destination}`)).toBeInTheDocument();
  });
});
