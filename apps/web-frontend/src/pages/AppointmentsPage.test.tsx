import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthContext';
import { AppointmentsPage } from './AppointmentsPage';
import { EditAppointmentPage, NewAppointmentPage } from './AppointmentFormPage';
import { jsonResponse, signIn } from '../test/utils';
import { toStartsAt } from '../appointments/time';
import type { Appointment, Provider } from '../api/types';

const PROVIDER: Provider = {
  providerId: 42,
  type: 'dentist',
  name: 'Dr. Priya Nair, DDS',
  practiceName: 'Northstar Family Dental',
  specialty: 'General Dentistry',
  address: '123 Main St',
  city: 'Rogers',
  state: 'MN',
  zip: '55374',
  phone: '763-555-0142',
  latitude: 45.1888,
  longitude: -93.5533,
  distanceMiles: null,
  acceptingNewPatients: true,
  networkTier: 'Tier 1',
  hours: 'Mon-Fri 8am-5pm',
  open24Hours: false,
};

function appointment(id: number, startsAt: string, reason: string | null = 'Cleaning'): Appointment {
  return {
    appointmentId: id,
    startsAt,
    durationMinutes: 30,
    reason,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    provider: {
      providerId: PROVIDER.providerId,
      type: PROVIDER.type,
      name: PROVIDER.name,
      practiceName: PROVIDER.practiceName,
      specialty: PROVIDER.specialty,
      address: PROVIDER.address,
      city: PROVIDER.city,
      state: PROVIDER.state,
      zip: PROVIDER.zip,
      phone: PROVIDER.phone,
    },
  };
}

function futureDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

type Call = { url: string; method: string; body: unknown };

function stubApi(appointments: Appointment[], overrides: (call: Call) => Response | undefined = () => undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const custom = overrides(call);
      if (custom) return custom;
      if (url === '/api/v1/members/me/appointments' && call.method === 'GET') return jsonResponse(appointments);
      const match = url.match(/^\/api\/v1\/members\/me\/appointments\/(\d+)$/);
      if (match && call.method === 'GET') {
        const found = appointments.find((a) => a.appointmentId === Number(match[1]));
        return found ? jsonResponse(found) : jsonResponse({ error: { code: 'not_found', message: 'Appointment was not found.' } }, 404);
      }
      if (match && call.method === 'DELETE') return new Response(null, { status: 204 });
      if (url === '/api/v1/providers/42') return jsonResponse(PROVIDER);
      return jsonResponse({ error: { code: 'not_found', message: 'nope' } }, 404);
    }),
  );
  return calls;
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

function renderAt(route: string) {
  signIn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <Routes>
            <Route path="/appointments" element={<AppointmentsPage />} />
            <Route path="/appointments/new" element={<NewAppointmentPage />} />
            <Route path="/appointments/:appointmentId/edit" element={<EditAppointmentPage />} />
          </Routes>
          <Where />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppointmentsPage', () => {
  it('lists upcoming and past appointments with provider details', async () => {
    stubApi([appointment(1, '2020-01-01T15:00:00Z', null), appointment(2, toStartsAt(futureDate(5), '09:00'))]);
    renderAt('/appointments');

    const upcoming = await screen.findByRole('region', { name: 'Upcoming' });
    expect(within(upcoming).getByText('Dr. Priya Nair, DDS')).toBeInTheDocument();
    expect(within(upcoming).getByText('Cleaning')).toBeInTheDocument();
    expect(within(upcoming).getByRole('link', { name: 'Reschedule or edit' })).toHaveAttribute('href', '/appointments/2/edit');
    expect(screen.getByRole('region', { name: 'Past' })).toBeInTheDocument();
    expect(screen.getByText('You have 1 upcoming appointment.')).toBeInTheDocument();
  });

  it('asks before cancelling, then deletes the appointment', async () => {
    const calls = stubApi([appointment(7, toStartsAt(futureDate(3), '10:00'))]);
    renderAt('/appointments');

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel appointment' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, cancel it' }));

    expect(await screen.findByText(/was cancelled/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/members/me/appointments/7')).toBe(true);
  });

  it('shows an empty state with a way to find a provider', async () => {
    stubApi([]);
    renderAt('/appointments');
    expect(await screen.findByText(/No upcoming appointments/)).toBeInTheDocument();
  });
});

describe('Booking and editing', () => {
  it('books a visit with the provider from Find care and returns to the list', async () => {
    const date = futureDate(10);
    const calls = stubApi([], (call) =>
      call.method === 'POST' ? jsonResponse(appointment(9, String((call.body as { startsAt: string }).startsAt)), 201) : undefined,
    );
    renderAt('/appointments/new?providerId=42');

    expect(await screen.findByRole('heading', { name: 'Dr. Priya Nair, DDS' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Date'), date);
    await userEvent.selectOptions(screen.getByLabelText('Time'), '10:30');
    await userEvent.type(screen.getByLabelText('Reason for visit (optional)'), 'Tooth pain');
    await userEvent.click(screen.getByRole('button', { name: 'Book appointment' }));

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/appointments'));
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.url).toBe('/api/v1/members/me/appointments');
    expect(post?.body).toEqual({ providerId: 42, startsAt: toStartsAt(date, '10:30'), reason: 'Tooth pain' });
  });

  it('shows the API conflict when the slot is taken', async () => {
    stubApi([], (call) =>
      call.method === 'POST'
        ? jsonResponse({ error: { code: 'conflict', message: 'That time is no longer available with this provider. Pick another time.' } }, 409)
        : undefined,
    );
    renderAt('/appointments/new?providerId=42');

    await screen.findByRole('heading', { name: 'Dr. Priya Nair, DDS' });
    await userEvent.type(screen.getByLabelText('Date'), futureDate(4));
    await userEvent.selectOptions(screen.getByLabelText('Time'), '09:00');
    await userEvent.click(screen.getByRole('button', { name: 'Book appointment' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('no longer available');
  });

  it('validates the form before calling the API', async () => {
    const calls = stubApi([]);
    renderAt('/appointments/new?providerId=42');

    await screen.findByRole('heading', { name: 'Dr. Priya Nair, DDS' });
    await userEvent.click(screen.getByRole('button', { name: 'Book appointment' }));

    expect(screen.getByText('Choose a date')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('prefills the edit form and sends a PUT with the new time', async () => {
    const date = futureDate(6);
    const existing = appointment(3, toStartsAt(date, '13:00'), 'Checkup');
    const calls = stubApi([existing], (call) => (call.method === 'PUT' ? jsonResponse(existing) : undefined));
    renderAt('/appointments/3/edit');

    expect(await screen.findByLabelText('Date')).toHaveValue(date);
    expect(screen.getByLabelText('Time')).toHaveValue('13:00');
    expect(screen.getByLabelText('Reason for visit (optional)')).toHaveValue('Checkup');

    await userEvent.selectOptions(screen.getByLabelText('Time'), '14:30');
    await userEvent.clear(screen.getByLabelText('Reason for visit (optional)'));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.url).toBe('/api/v1/members/me/appointments/3');
    expect(put?.body).toEqual({ startsAt: toStartsAt(date, '14:30'), reason: null });
  });
});
