import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { WellnessPage } from './WellnessPage';
import { IdCardPage } from './IdCardPage';
import { ID_CARD, jsonResponse, renderWithProviders } from '../test/utils';
import type { WellnessProgram } from '../api/types';

const PROGRAMS: WellnessProgram[] = [
  { programId: 3, name: 'Walk 10K Challenge', category: 'Fitness', description: 'Walk 10,000 steps a day.', durationWeeks: 8, reward: '$50 gift card', enrolled: false },
  { programId: 5, name: 'Sleep Reset', category: 'Sleep', description: 'Build a bedtime routine.', durationWeeks: 4, reward: 'Smart plug', enrolled: true },
];

describe('WellnessPage', () => {
  it('enrolls in a program and refreshes the list so the badge appears', async () => {
    let enrolled = false;
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith('/api/v1/wellness/programs?') || input === '/api/v1/wellness/programs') {
        return jsonResponse(PROGRAMS.map((p) => (p.programId === 3 ? { ...p, enrolled } : p)));
      }
      if (input === '/api/v1/wellness/enrollments') return jsonResponse([]);
      if (input === '/api/v1/wellness/programs/3/enroll' && init?.method === 'POST') {
        enrolled = true;
        return jsonResponse({ enrollmentId: 10, programId: 3, programName: 'Walk 10K Challenge', enrolledAt: '2026-12-17T00:00:00Z', status: 'active' }, 201);
      }
      return jsonResponse({ error: { code: 'not_found', message: 'nope' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<WellnessPage />, { route: '/wellness', authenticated: true });

    const enrollButton = await screen.findByRole('button', { name: 'Enroll in Walk 10K Challenge' });
    expect(screen.getByText('Enrolled')).toBeInTheDocument();
    await userEvent.click(enrollButton);

    expect(await screen.findByRole('button', { name: 'Unenroll from Walk 10K Challenge' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/wellness/programs/3/enroll',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('filters programs by category', async () => {
    const fetchMock = vi.fn(async (input: string) => {
      if (input.startsWith('/api/v1/wellness/programs')) return jsonResponse(PROGRAMS);
      return jsonResponse([]);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<WellnessPage />, { route: '/wellness', authenticated: true });

    await screen.findByText('Walk 10K Challenge');
    await userEvent.click(screen.getByRole('button', { name: 'Sleep' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/v1/wellness/programs?category=Sleep')).toBe(true),
    );
    expect(screen.getByRole('button', { name: 'Sleep' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('IdCardPage', () => {
  it('flips between front and back and exposes the state with aria-pressed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(ID_CARD)));
    renderWithProviders(<IdCardPage />, { route: '/id-card', authenticated: true });

    const flip = await screen.findByRole('button', { name: 'Flip card' });
    expect(flip).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Front of ID card')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByLabelText('Back of ID card')).toHaveAttribute('aria-hidden', 'true');

    await userEvent.click(flip);
    expect(flip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Front of ID card')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByLabelText('Back of ID card')).toHaveAttribute('aria-hidden', 'false');
    expect(screen.getByText('610279')).toBeInTheDocument();
  });

  it('prints the card with the print button', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(ID_CARD)));
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderWithProviders(<IdCardPage />, { route: '/id-card', authenticated: true });

    await userEvent.click(await screen.findByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledTimes(1);
  });
});
