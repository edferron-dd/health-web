import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FindCarePage } from './FindCarePage';
import { MEMBER, jsonResponse, renderWithProviders } from '../test/utils';
import type { Provider, ProviderSearchResult } from '../api/types';

const DENTIST: Provider = {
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
  distanceMiles: 1.4,
  acceptingNewPatients: true,
  networkTier: 'Tier 1',
  hours: 'Mon-Fri 8am-5pm',
  open24Hours: false,
};

const RESULTS: ProviderSearchResult = { total: 1, page: 1, pageSize: 10, items: [DENTIST] };

function stubApi(handlers: { providers?: () => Response } = {}) {
  const fetchMock = vi.fn(async (input: string) => {
    if (input.startsWith('/api/v1/providers/specialties')) return jsonResponse(['General Dentistry']);
    if (input.startsWith('/api/v1/providers?')) return handlers.providers?.() ?? jsonResponse(RESULTS);
    if (input === '/api/v1/members/me') return jsonResponse(MEMBER);
    return jsonResponse({ error: { code: 'not_found', message: 'nope' } }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('FindCarePage', () => {
  it('asks for a ZIP code and does not search when none is available', async () => {
    const fetchMock = stubApi();
    renderWithProviders(<FindCarePage />, { path: '/find-care/:type', route: '/find-care/dentist' });
    expect(await screen.findByText(/Enter a ZIP code to search/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/v1/providers?'))).toBe(false);
  });

  it('rejects a malformed ZIP typed into the search form', async () => {
    const fetchMock = stubApi();
    renderWithProviders(<FindCarePage />, { path: '/find-care/:type', route: '/find-care/dentist' });
    await userEvent.type(screen.getByLabelText('ZIP code'), '5537');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('ZIP code must be 5 digits')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('/api/v1/providers?'))).toBe(false);
  });

  it('searches dentists by ZIP and renders distance and acceptance badges', async () => {
    const fetchMock = stubApi();
    renderWithProviders(<FindCarePage />, { path: '/find-care/:type', route: '/find-care/dentist?zip=55374&radius=25' });

    expect(await screen.findByText('Dr. Priya Nair, DDS')).toBeInTheDocument();
    expect(screen.getByText('1.4 mi')).toBeInTheDocument();
    expect(screen.getByText('Accepting new patients')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '763-555-0142' })).toHaveAttribute('href', 'tel:7635550142');

    const query = String(fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/v1/providers?'))?.[0]);
    expect(query).toContain('type=dentist');
    expect(query).toContain('zip=55374');
    expect(query).toContain('radius=25');
  });

  it('defaults the ZIP to the signed-in member ZIP', async () => {
    const fetchMock = stubApi();
    renderWithProviders(<FindCarePage />, { path: '/find-care/:type', route: '/find-care/dentist', authenticated: true });

    expect(await screen.findByText('Dr. Priya Nair, DDS')).toBeInTheDocument();
    const query = String(fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/v1/providers?'))?.[0]);
    expect(query).toContain('zip=55374');
  });

  it('shows an error alert when the search fails', async () => {
    stubApi({
      providers: () => jsonResponse({ error: { code: 'not_found', message: 'Unknown ZIP code' } }, 404),
    });
    renderWithProviders(<FindCarePage />, { path: '/find-care/:type', route: '/find-care/dentist?zip=00000' });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Unknown ZIP code'));
  });

  it('renders a not-found page for an unknown provider type', () => {
    stubApi();
    renderWithProviders(<FindCarePage />, { path: '/find-care/:type', route: '/find-care/chiropractor' });
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
