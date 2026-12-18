import { ApiError, handleUnauthorized } from './http';
import { parseSse } from './sse';
import type { ApiErrorBody } from './types';

export type ChatEvent =
  | { type: 'session'; sessionId: string }
  | { type: 'token'; text: string }
  | { type: 'tool_call'; name: string; status: 'started' | 'completed' | 'failed' }
  | { type: 'done'; stopReason: string }
  | { type: 'error'; code: string; message: string };

export interface StreamChatOptions {
  message: string;
  sessionId?: string;
  token: string;
  signal: AbortSignal;
  onEvent: (event: ChatEvent) => void;
}

export async function streamChat(options: StreamChatOptions): Promise<void> {
  const { message, sessionId, token, signal, onEvent } = options;
  let response: Response;
  try {
    response = await fetch('/api/v1/chat', {
      method: 'POST',
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(sessionId ? { sessionId, message } : { message }),
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new ApiError(0, 'network_error', 'Could not reach the assistant. Try again.');
  }

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => '');
    let body: Partial<ApiErrorBody> | undefined;
    try {
      body = JSON.parse(text) as Partial<ApiErrorBody>;
    } catch {
      body = undefined;
    }
    if (response.status === 401) handleUnauthorized();
    throw new ApiError(
      response.status,
      body?.error?.code ?? 'internal',
      body?.error?.message ?? `Chat request failed with status ${response.status}`,
      body?.error?.traceId,
    );
  }

  for await (const raw of parseSse(response.body)) {
    const event = toChatEvent(raw.event, raw.data);
    if (event) onEvent(event);
  }
}

function toChatEvent(name: string, data: string): ChatEvent | null {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (name) {
    case 'session':
      return { type: 'session', sessionId: String(payload.sessionId) };
    case 'token':
      return { type: 'token', text: String(payload.text ?? '') };
    case 'tool_call':
      return {
        type: 'tool_call',
        name: String(payload.name),
        status: payload.status as 'started' | 'completed' | 'failed',
      };
    case 'done':
      return { type: 'done', stopReason: String(payload.stopReason ?? 'end_turn') };
    case 'error':
      return {
        type: 'error',
        code: String(payload.code ?? 'internal'),
        message: String(payload.message ?? 'The assistant hit an error.'),
      };
    default:
      return null;
  }
}
