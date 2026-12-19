import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OpenFeatureTestProvider } from '@openfeature/react-sdk';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { RequireFlag } from '../components/FeatureGate';
import { CLAIMS_FLAG } from '../flags';
import { ClaimDetailPage, ClaimsPage } from './ClaimsPage';
import { NewClaimPage } from './NewClaimPage';
import { jsonResponse, signIn } from '../test/utils';
import { todayUtc } from '../claims/claims';
import type { Appointment, Claim } from '../api/types';

function claim(id: number, overrides: Partial<Claim> = {}): Claim {
  return {
    claimId: id,
    claimNumber: `CLM-${String(id).padStart(7, '0')}`,
    claimType: 'medical',
    serviceDate: '2026-11-02',
    description: `Visit ${id}`,
    billedAmount: 200,
    allowedAmount: 150,
    memberOwes: 30,
    status: 'paid',
    statusReason: null,
    submittedAt: '2026-11-03T10:00:00Z',
    updatedAt: '2026-11-10T10:00:00Z',
    provider: {
      providerId: 7,
      type: 'medical',
      name: 'Dr. Rachel Garcia, NP',
      practiceName: 'Rogers Family Clinic',
      city: 'Rogers',
      state: 'MN',
      inNetwork: true,
    },
    ...overrides,
  };
}

const APPOINTMENT: Appointment = {
  appointmentId: 1,
  startsAt: '2026-10-01T15:00:00Z',
  durationMinutes: 30,
  reason: null,
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
  provider: {
    providerId: 7,
    type: 'medical',
    name: 'Dr. Rachel Garcia, NP',
    practiceName: 'Rogers Family Clinic',
    specialty: 'Family Medicine',
    address: '1 Main St',
    city: 'Rogers',
    state: 'MN',
    zip: '55374',
    phone: '763-555-0100',
  },
};

type Call = { url: string; method: string; body: unknown };

function stubApi(claims: Claim[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      if (url === '/api/v1/members/me/claims' && call.method === 'GET') return jsonResponse(claims);
      if (url === '/api/v1/members/me/claims' && call.method === 'POST') {
        const body = call.body as Claim & { providerName?: string };
        return jsonResponse(claim(99, { ...body, status: 'submitted', allowedAmount: null, memberOwes: null }), 201);
      }
      const match = url.match(/^\/api\/v1\/members\/me\/claims\/(\d+)$/);
      if (match) {
        const found = claims.find((c) => c.claimId === Number(match[1]));
        return found ? jsonResponse(found) : jsonResponse({ error: { code: 'not_found', message: 'Claim was not found.' } }, 404);
      }
      if (url === '/api/v1/members/me/appointments') return jsonResponse([APPOINTMENT]);
      return jsonResponse({ error: { code: 'not_found', message: 'nope' } }, 404);
    }),
  );
  return calls;
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

function gated(page: ReactNode) {
  return <RequireFlag flag={CLAIMS_FLAG}>{page}</RequireFlag>;
}

function renderAt(route: string, flagOn = true) {
  signIn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <OpenFeatureTestProvider flagValueMap={{ [CLAIMS_FLAG]: flagOn }}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[route]}>
          <AuthProvider>
            <Routes>
              <Route path="/claims" element={gated(<ClaimsPage />)} />
              <Route path="/claims/new" element={gated(<NewClaimPage />)} />
              <Route path="/claims/:claimId" element={gated(<ClaimDetailPage />)} />
            </Routes>
            <Where />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </OpenFeatureTestProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('ClaimsPage', () => {
  it('lists claims with status, network and amounts', async () => {
    stubApi([
      claim(2, {
        status: 'submitted',
        allowedAmount: null,
        memberOwes: null,
        provider: { ...claim(2).provider, providerId: null, name: 'Lakeside Urgent Care', inNetwork: false },
      }),
      claim(1),
    ]);
    renderAt('/claims');

    const list = await screen.findByRole('list', { name: 'Your claims' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('Submitted')).toHaveClass('status-badge--neutral');
    expect(within(cards[0]).getByText('Out of network')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Paid')).toHaveClass('status-badge--success');
    expect(within(cards[1]).getByRole('link', { name: 'Visit 1' })).toHaveAttribute('href', '/claims/1');
    expect(screen.getByText('2 claims on file, 1 still being processed.')).toBeInTheDocument();
    const summary = screen.getByLabelText('Claims summary');
    expect(within(summary).getByText('$30.00')).toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    stubApi([]);
    renderAt('/claims');
    expect(await screen.findByText(/No claims yet/)).toBeInTheDocument();
  });

  it('is not found while the claims-feature flag is off', async () => {
    const calls = stubApi([claim(1)]);
    renderAt('/claims', false);
    expect(await screen.findByRole('heading', { name: /not found/i })).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/claims'))).toBe(false);
  });
});

describe('ClaimDetailPage', () => {
  it('shows a denied claim with its reason', async () => {
    stubApi([claim(3, { status: 'denied', statusReason: 'Not covered by your plan.', allowedAmount: null, memberOwes: null })]);
    renderAt('/claims/3');

    expect(await screen.findByRole('heading', { name: 'Visit 3' })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Not covered by your plan.');
    expect(screen.getByRole('note')).toHaveClass('alert--error');
    expect(screen.getAllByText('Not processed yet')).toHaveLength(2);
  });

  it("reports another member's claim as not found", async () => {
    stubApi([]);
    renderAt('/claims/42');
    expect(await screen.findByRole('alert')).toHaveTextContent('Claim was not found.');
  });
});

describe('NewClaimPage', () => {
  it('files an in-network claim with a provider from past appointments', async () => {
    const calls = stubApi([]);
    renderAt('/claims/new');
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText('Type of claim'), 'medical');
    await screen.findByRole('option', { name: /Dr. Rachel Garcia, NP/ });
    await user.selectOptions(screen.getByLabelText('Provider'), '7');
    await user.type(screen.getByLabelText('Date of service'), todayUtc());
    await user.type(screen.getByLabelText('What was the service?'), 'Follow-up visit');
    await user.type(screen.getByLabelText('Amount billed (USD)'), '$1,250.50');
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));

    expect(await screen.findByTestId('where')).toHaveTextContent('/claims');
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      claimType: 'medical',
      serviceDate: todayUtc(),
      description: 'Follow-up visit',
      billedAmount: 1250.5,
      providerId: 7,
    });
    expect(await screen.findByText(/Claim CLM-0000099 for \$1,250.50 was submitted\./)).toBeInTheDocument();
  });

  it('files an out-of-network claim by provider name', async () => {
    const calls = stubApi([]);
    renderAt('/claims/new');
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText('Type of claim'), 'vision');
    await user.selectOptions(screen.getByLabelText('Provider'), 'other');
    await user.type(screen.getByLabelText('Provider name'), 'ClearSight Optical');
    await user.type(screen.getByLabelText('Date of service'), todayUtc());
    await user.type(screen.getByLabelText('What was the service?'), 'Frames');
    await user.type(screen.getByLabelText('Amount billed (USD)'), '89');
    await user.click(screen.getByRole('button', { name: 'Submit claim' }));

    await screen.findByText(/was submitted/);
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({ claimType: 'vision', providerName: 'ClearSight Optical', billedAmount: 89 });
    expect(post?.body).not.toHaveProperty('providerId');
  });

  it('shows field errors and sends nothing when the form is incomplete', async () => {
    const calls = stubApi([]);
    renderAt('/claims/new');

    await userEvent.click(await screen.findByRole('button', { name: 'Submit claim' }));
    expect(screen.getByText('Choose the type of claim.')).toBeInTheDocument();
    expect(screen.getByText('Enter the amount billed, such as 125.00.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});
