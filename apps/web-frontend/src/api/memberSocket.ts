import { ApiError, toResult } from './http';
import {
  startSocketResource,
  stopSocketResource,
  trackSocketError,
  trackSocketEvent,
  type SocketTraceIds,
} from '../observability';

// Member API calls (profile, ID card, wellness) travel over one WebSocket instead of fetch.
// Frame protocol (Member.Api/MemberSocket.cs):
//   -> {"type":"request","id":"1","method":"GET","path":"/api/v1/members/me","token":"…","headers":{…},"body":…}
//   <- {"type":"response","id":"1","status":200,"body":…}
// The server replays each frame against its own HTTP routes, so statuses and error bodies match HTTP.

export const MEMBER_SOCKET_PATH = '/api/v1/members/ws';
const REQUEST_TIMEOUT_MS = 15_000;
const NETWORK_MESSAGE = 'Could not reach the server. Check your connection and try again.';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
  token: string | null | undefined;
  resourceKey: string;
  resourceUrl: string;
  trace: SocketTraceIds;
}

interface ResponseFrame {
  type: 'response';
  id: string;
  status: number;
  body?: unknown;
}

export function memberSocketUrl(location: Pick<Location, 'protocol' | 'host'> = window.location): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${MEMBER_SOCKET_PATH}`;
}

/** Positive 63-bit random id, as RUM's tracer uses. */
function randomId(): bigint {
  const words = crypto.getRandomValues(new Uint32Array(2));
  const id = ((BigInt(words[0] & 0x7fffffff) << 32n) | BigInt(words[1])) || 1n;
  return id;
}

const hex16 = (id: bigint) => id.toString(16).padStart(16, '0');

/** Trace headers the server continues from; same shape RUM injects on fetch (datadog + W3C). */
function newTrace(): { ids: SocketTraceIds; headers: Record<string, string> } {
  const traceId = randomId();
  const spanId = randomId();
  return {
    ids: { traceId: traceId.toString(), spanId: spanId.toString() },
    headers: {
      traceparent: `00-0000000000000000${hex16(traceId)}-${hex16(spanId)}-01`,
      'x-datadog-trace-id': traceId.toString(),
      'x-datadog-parent-id': spanId.toString(),
      'x-datadog-sampling-priority': '1',
      'x-datadog-origin': 'rum',
    },
  };
}

export class MemberSocketClient {
  private socket: WebSocket | null = null;
  private opening: Promise<WebSocket> | null = null;
  private readonly pending = new Map<string, Pending>();
  private nextId = 1;
  private connectCount = 0;

  constructor(private readonly url: () => string = () => memberSocketUrl()) {}

  request<T>(method: Method, path: string, options: { token?: string | null; body?: unknown } = {}): Promise<T> {
    const id = String(this.nextId++);
    const trace = newTrace();
    const resourceUrl = this.url().replace(MEMBER_SOCKET_PATH, path);
    const resourceKey = `member-socket-${id}`;
    startSocketResource(resourceKey, resourceUrl, method, { websocket: { message_id: id, path } });

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.settle(id, { status: 0, error: new ApiError(0, 'network_error', 'The server took too long to respond. Please try again.') });
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
        token: options.token,
        resourceKey,
        resourceUrl,
        trace: trace.ids,
      });

      const frame = JSON.stringify({
        type: 'request',
        id,
        method,
        path,
        token: options.token ?? undefined,
        headers: trace.headers,
        body: options.body,
      });
      this.connect()
        .then((socket) => socket.send(frame))
        .catch(() => this.settle(id, { status: 0, error: new ApiError(0, 'network_error', NETWORK_MESSAGE) }));
    });
  }

  /** Closes the socket; used on sign-out and in tests. */
  close(): void {
    this.socket?.close(1000, 'client closed');
    this.socket = null;
    this.opening = null;
  }

  private connect(): Promise<WebSocket> {
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve(this.socket);
    if (this.opening) return this.opening;

    const url = this.url();
    const connectKey = `member-socket-connect-${++this.connectCount}`;
    const started = performance.now();
    startSocketResource(connectKey, url, 'GET', { websocket: { event: 'connect' } });

    this.opening = new Promise<WebSocket>((resolve, reject) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch (err) {
        stopSocketResource(connectKey, url, 0, 0);
        this.opening = null;
        reject(err);
        return;
      }

      socket.addEventListener('open', () => {
        stopSocketResource(connectKey, url, 101, 0);
        trackSocketEvent('websocket.open', { url, connect_ms: Math.round(performance.now() - started) });
        this.socket = socket;
        this.opening = null;
        resolve(socket);
      });
      socket.addEventListener('message', (event: MessageEvent) => this.onMessage(event.data));
      socket.addEventListener('error', () => {
        trackSocketError('Member API WebSocket error', { url, ready_state: socket.readyState });
      });
      socket.addEventListener('close', (event: CloseEvent) => {
        const wasOpen = this.socket === socket;
        if (wasOpen) this.socket = null;
        if (this.opening && !wasOpen) {
          stopSocketResource(connectKey, url, 0, 0);
          this.opening = null;
          reject(new Error('WebSocket closed before opening'));
        }
        trackSocketEvent('websocket.close', { url, code: event.code, reason: event.reason, was_clean: event.wasClean });
        // Requests in flight on this connection cannot be answered; the next request reconnects.
        for (const id of [...this.pending.keys()]) {
          this.settle(id, { status: 0, error: new ApiError(0, 'network_error', NETWORK_MESSAGE) });
        }
      });
    });
    return this.opening;
  }

  private onMessage(data: unknown): void {
    if (typeof data !== 'string') return;
    let frame: Partial<ResponseFrame>;
    try {
      frame = JSON.parse(data) as Partial<ResponseFrame>;
    } catch {
      trackSocketError('Member API WebSocket sent invalid JSON', {});
      return;
    }
    if (frame.type !== 'response' || typeof frame.id !== 'string' || typeof frame.status !== 'number') return;
    this.settle(frame.id, { status: frame.status, body: frame.body, size: data.length });
  }

  private settle(id: string, outcome: { status: number; body?: unknown; size?: number; error?: ApiError }): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    clearTimeout(pending.timer);
    // Only answered requests reached the server, so only they link to an APM trace.
    stopSocketResource(
      pending.resourceKey,
      pending.resourceUrl,
      outcome.status,
      outcome.size ?? 0,
      outcome.status > 0 ? pending.trace : undefined,
    );

    if (outcome.error) {
      pending.reject(outcome.error);
      return;
    }
    try {
      pending.resolve(toResult(outcome.status, outcome.body, pending.token));
    } catch (err) {
      pending.reject(err);
    }
  }
}

export const memberSocket = new MemberSocketClient();

export function memberRequest<T>(method: Method, path: string, options: { token?: string | null; body?: unknown } = {}): Promise<T> {
  return memberSocket.request<T>(method, path, options);
}
