import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthContext';
import { setSession } from '../api/session-store';
import type { LoginResponse, Member, IdCard } from '../api/types';

export const TEST_TOKEN = 'test-token';

export const MEMBER: Member = {
  memberId: 1,
  memberNumber: 'HW100000001',
  firstName: 'Alex',
  lastName: 'Rivera',
  email: 'demo.member@example.com',
  dob: '1985-04-12',
  zip: '55374',
  phone: null,
  plan: { planId: 1, name: 'Choice PPO Gold', type: 'PPO' },
};

export const ID_CARD: IdCard = {
  memberId: 1,
  memberNumber: 'HW100000001',
  memberName: 'Alex Rivera',
  groupNumber: 'GRP-88421',
  planName: 'Choice PPO Gold',
  planType: 'PPO',
  effectiveDate: '2025-01-01',
  rxBin: '610279',
  rxPcn: '9999',
  rxGroup: 'HWRX01',
  copays: { primaryCare: 20, specialist: 40, urgentCare: 60, emergencyRoom: 250 },
  payerId: '87726',
  memberServicesPhone: '1-800-555-0100',
  providerServicesPhone: '1-800-555-0101',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function signIn(): void {
  const login: LoginResponse = {
    accessToken: TEST_TOKEN,
    tokenType: 'Bearer',
    expiresIn: 28800,
    member: { memberId: MEMBER.memberId, firstName: MEMBER.firstName, lastName: MEMBER.lastName },
  };
  setSession(login);
}

export function renderWithProviders(
  ui: ReactElement,
  options: { route?: string; path?: string; authenticated?: boolean } = {},
) {
  const { route = '/', path = '*', authenticated = false } = options;
  if (authenticated) signIn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <Routes>
            <Route path={path} element={ui} />
            <Route path="/login" element={<p>Login page</p>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
