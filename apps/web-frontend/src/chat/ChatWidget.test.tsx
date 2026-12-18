import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChatWidget } from './ChatWidget';
import { renderWithProviders } from '../test/utils';

function controlledSseResponse() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  return {
    response: new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    push: (chunk: string) => controller.enqueue(encoder.encode(chunk)),
    close: () => controller.close(),
  };
}

describe('ChatWidget', () => {
  it('is visible when signed out and asks the visitor to sign in instead of calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ChatWidget />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask HealthWeb' }));

    expect(screen.getByRole('dialog', { name: 'HealthWeb assistant' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Sign in to chat' }));
    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('streams tokens incrementally and shows tool chips during a lookup', async () => {
    const sse = controlledSseResponse();
    const fetchMock = vi.fn(async () => sse.response);
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ChatWidget />, { authenticated: true });
    await userEvent.click(screen.getByRole('button', { name: 'Ask HealthWeb' }));
    await userEvent.type(screen.getByLabelText('Message'), 'Find a dentist near me');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/chat',
      expect.objectContaining({ method: 'POST' }),
    );
    const sent = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(sent).toEqual({ message: 'Find a dentist near me' });

    sse.push('event: session\ndata: {"sessionId":"s-1"}\n\n');
    sse.push('event: tool_call\ndata: {"name":"search_providers","status":"started"}\n\n');
    expect(await screen.findByText('Searching providers…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();

    sse.push('event: token\ndata: {"text":"Here "}\n\n');
    await waitFor(() => expect(screen.getByRole('log')).toHaveTextContent('Here'));

    sse.push('event: tool_call\ndata: {"name":"search_providers","status":"completed"}\n\n');
    sse.push('event: token\ndata: {"text":"are two."}\n\n');
    sse.push('event: done\ndata: {"stopReason":"end_turn","usage":{"inputTokens":1,"outputTokens":2}}\n\n');
    sse.close();

    await waitFor(() => expect(screen.getByRole('log')).toHaveTextContent('Here are two.'));
    expect(screen.getByText('Searching providers ✓')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(window.sessionStorage.getItem('hw.chat.sessionId')).toBe('s-1');
  });

  it('shows the error message from an upstream error event', async () => {
    const sse = controlledSseResponse();
    vi.stubGlobal('fetch', vi.fn(async () => sse.response));

    renderWithProviders(<ChatWidget />, { authenticated: true });
    await userEvent.click(screen.getByRole('button', { name: 'Ask HealthWeb' }));
    await userEvent.type(screen.getByLabelText('Message'), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    sse.push('event: error\ndata: {"code":"upstream_error","message":"The assistant is unavailable."}\n\n');
    sse.close();

    expect(await screen.findByRole('alert')).toHaveTextContent('The assistant is unavailable.');
  });

  it('clears the local conversation on New chat', async () => {
    const sse = controlledSseResponse();
    vi.stubGlobal('fetch', vi.fn(async () => sse.response));

    renderWithProviders(<ChatWidget />, { authenticated: true });
    await userEvent.click(screen.getByRole('button', { name: 'Ask HealthWeb' }));
    await userEvent.type(screen.getByLabelText('Message'), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    sse.push('event: session\ndata: {"sessionId":"s-2"}\n\n');
    sse.push('event: done\ndata: {"stopReason":"end_turn"}\n\n');
    sse.close();

    await waitFor(() => expect(window.sessionStorage.getItem('hw.chat.sessionId')).toBe('s-2'));
    await userEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(screen.getByRole('log')).not.toHaveTextContent('Hello');
    expect(window.sessionStorage.getItem('hw.chat.sessionId')).toBeNull();
  });
});
