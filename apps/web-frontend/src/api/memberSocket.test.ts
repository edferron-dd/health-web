import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FetchBackedWebSocket } from '../test/fetchBackedWebSocket';
import { jsonResponse } from '../test/utils';

const tracking = vi.hoisted(() => ({
  startSocketResource: vi.fn(),
  stopSocketResource: vi.fn(),
  trackSocketEvent: vi.fn(),
  trackSocketError: vi.fn(),
}));
vi.mock('../observability', () => tracking);

import { ApiError, setUnauthorizedHandler } from './http';
import { MemberSocketClient, memberSocketUrl } from './memberSocket';

const URL = 'ws://portal.test/api/v1/members/ws';
let client: MemberSocketClient;

beforeEach(() => {
  vi.clearAllMocks();
  client = new MemberSocketClient(() => URL);
});

afterEach(() => {
  client.close();
  setUnauthorizedHandler(null);
});

const lastSocket = () => FetchBackedWebSocket.instances.at(-1)!;

describe('memberSocketUrl', () => {
  it('uses wss on https pages and ws on http pages', () => {
    expect(memberSocketUrl({ protocol: 'https:', host: 'a.example' })).toBe('wss://a.example/api/v1/members/ws');
    expect(memberSocketUrl({ protocol: 'http:', host: 'a.example:5173' })).toBe('ws://a.example:5173/api/v1/members/ws');
  });
});

describe('MemberSocketClient', () => {
  it('sends Member API calls as socket frames, not fetch requests to the URL', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ memberId: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(client.request('GET', '/api/v1/members/me', { token: 'tok' })).resolves.toEqual({ memberId: 1 });

    const socket = lastSocket();
    expect(socket.url).toBe(URL);
    expect(socket.sent[0]).toMatchObject({ type: 'request', method: 'GET', path: '/api/v1/members/me', token: 'tok' });
  });

  it('reuses one connection for many requests', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([])));

    await Promise.all([
      client.request('GET', '/api/v1/wellness/programs', { token: 't' }),
      client.request('GET', '/api/v1/wellness/enrollments', { token: 't' }),
    ]);

    expect(FetchBackedWebSocket.instances).toHaveLength(1);
    expect(lastSocket().sent).toHaveLength(2);
  });

  it('sends Datadog and W3C trace headers and reports the request as a RUM resource linked to that trace', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ enrollmentId: 9 }, 201)));

    await client.request('POST', '/api/v1/wellness/programs/3/enroll', { token: 't' });

    const headers = lastSocket().sent[0].headers as Record<string, string>;
    const traceId = BigInt(headers['x-datadog-trace-id']);
    const spanId = BigInt(headers['x-datadog-parent-id']);
    expect(headers.traceparent).toBe(
      `00-0000000000000000${traceId.toString(16).padStart(16, '0')}-${spanId.toString(16).padStart(16, '0')}-01`,
    );
    expect(headers['x-datadog-sampling-priority']).toBe('1');

    const requestStart = tracking.startSocketResource.mock.calls.find(([key]) => !String(key).includes('connect'))!;
    expect(requestStart).toEqual([
      expect.any(String),
      'ws://portal.test/api/v1/wellness/programs/3/enroll',
      'POST',
      { websocket: { message_id: '1', path: '/api/v1/wellness/programs/3/enroll' } },
    ]);
    const requestStop = tracking.stopSocketResource.mock.calls.find(([key]) => key === requestStart[0])!;
    expect(requestStop[2]).toBe(201);
    expect(requestStop[4]).toEqual({ traceId: traceId.toString(), spanId: spanId.toString() });
  });

  it('tracks the connection as a resource and an open action', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({})));

    await client.request('GET', '/api/v1/members/me', { token: 't' });

    expect(tracking.stopSocketResource).toHaveBeenCalledWith(expect.stringContaining('connect'), URL, 101, 0);
    expect(tracking.trackSocketEvent).toHaveBeenCalledWith('websocket.open', expect.objectContaining({ url: URL }));
  });

  it('raises the same ApiError as fetch, including the 401 sign-out hook', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: { code: 'unauthorized', message: 'Sign in again.' } }, 401)));

    const error = await client.request('GET', '/api/v1/members/me', { token: 'expired' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'unauthorized', message: 'Sign in again.' });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('fails in-flight requests when the socket closes, records it, and reconnects on the next call', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    const inFlight = client.request('GET', '/api/v1/members/me', { token: 't' });
    await vi.waitFor(() => expect(lastSocket().sent).toHaveLength(1));

    lastSocket().close(1006, 'gone');

    await expect(inFlight).rejects.toMatchObject({ status: 0, code: 'network_error' });
    expect(tracking.trackSocketEvent).toHaveBeenCalledWith('websocket.close', expect.objectContaining({ code: 1006, was_clean: false }));

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true })));
    await expect(client.request('GET', '/api/v1/members/me', { token: 't' })).resolves.toEqual({ ok: true });
    expect(FetchBackedWebSocket.instances).toHaveLength(2);
  });

  it('times out a request the server never answers', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
      const pending = client.request('GET', '/api/v1/members/me', { token: 't' });
      const assertion = expect(pending).rejects.toMatchObject({ code: 'network_error' });

      await vi.advanceTimersByTimeAsync(15_000);

      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
