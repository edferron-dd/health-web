/**
 * Test stand-in for the browser WebSocket used by src/api/memberSocket.ts. Each request frame is
 * replayed as the equivalent fetch call (what Member.Api/MemberSocket.cs does on the server), so
 * page tests can keep stubbing fetch while the code under test really talks over the socket.
 */
export class FetchBackedWebSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static readonly instances: FetchBackedWebSocket[] = [];

  readyState = FetchBackedWebSocket.CONNECTING;
  readonly sent: Record<string, unknown>[] = [];

  constructor(readonly url: string) {
    super();
    FetchBackedWebSocket.instances.push(this);
    queueMicrotask(() => {
      if (this.readyState !== FetchBackedWebSocket.CONNECTING) return;
      this.readyState = FetchBackedWebSocket.OPEN;
      this.dispatchEvent(new Event('open'));
    });
  }

  send(data: string): void {
    const frame = JSON.parse(data) as {
      id: string;
      method: string;
      path: string;
      token?: string;
      body?: unknown;
    };
    this.sent.push(frame);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (frame.body !== undefined) headers['Content-Type'] = 'application/json';
    if (frame.token) headers.Authorization = `Bearer ${frame.token}`;

    Promise.resolve(
      globalThis.fetch(frame.path, {
        method: frame.method,
        headers,
        body: frame.body === undefined ? undefined : JSON.stringify(frame.body),
      }),
    )
      .then(async (response) => {
        const text = response.status === 204 ? '' : await response.text();
        this.receive({ type: 'response', id: frame.id, status: response.status, body: text ? JSON.parse(text) : undefined });
      })
      .catch(() => this.close(1006, 'fetch failed'));
  }

  /** Delivers a server frame to the client. */
  receive(frame: unknown): void {
    if (this.readyState !== FetchBackedWebSocket.OPEN) return;
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }));
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === FetchBackedWebSocket.CLOSED) return;
    this.readyState = FetchBackedWebSocket.CLOSED;
    this.dispatchEvent(new CloseEvent('close', { code, reason, wasClean: code === 1000 }));
  }
}
