import { describe, expect, it } from 'vitest';
import { chatReducer, initialChatState, type ChatState } from './chatState';

function run(actions: Parameters<typeof chatReducer>[1][], start: ChatState = initialChatState): ChatState {
  return actions.reduce((state, action) => chatReducer(state, action), start);
}

describe('chatReducer', () => {
  it('appends the user message and an empty assistant bubble on send', () => {
    const state = run([{ type: 'send', text: 'Hi' }]);
    expect(state.streaming).toBe(true);
    expect(state.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'Hi'],
      ['assistant', ''],
    ]);
  });

  it('accumulates tokens into the active assistant bubble and records the session id', () => {
    const state = run([
      { type: 'send', text: 'Hi' },
      { type: 'event', event: { type: 'session', sessionId: 's-1' } },
      { type: 'event', event: { type: 'token', text: 'Here are ' } },
      { type: 'event', event: { type: 'token', text: 'two.' } },
      { type: 'event', event: { type: 'done', stopReason: 'end_turn' } },
    ]);
    expect(state.sessionId).toBe('s-1');
    expect(state.messages[1].content).toBe('Here are two.');
    expect(state.streaming).toBe(false);
  });

  it('tracks tool chips from started to completed', () => {
    const state = run([
      { type: 'send', text: 'Find a dentist' },
      { type: 'event', event: { type: 'tool_call', name: 'search_providers', status: 'started' } },
      { type: 'event', event: { type: 'tool_call', name: 'search_providers', status: 'completed' } },
    ]);
    expect(state.messages[1].chips).toEqual([{ id: 0, name: 'search_providers', status: 'completed' }]);
  });

  it('marks a started tool as failed when the tool reports failure', () => {
    const state = run([
      { type: 'send', text: 'x' },
      { type: 'event', event: { type: 'tool_call', name: 'get_id_card', status: 'started' } },
      { type: 'event', event: { type: 'tool_call', name: 'get_id_card', status: 'failed' } },
    ]);
    expect(state.messages[1].chips[0].status).toBe('failed');
  });

  it('keeps partial text and surfaces the message on error', () => {
    const state = run([
      { type: 'send', text: 'x' },
      { type: 'event', event: { type: 'token', text: 'Partial' } },
      { type: 'event', event: { type: 'error', code: 'upstream_error', message: 'Model unavailable' } },
    ]);
    expect(state.messages[1].content).toBe('Partial');
    expect(state.error).toBe('Model unavailable');
    expect(state.streaming).toBe(false);
  });

  it('restores persisted messages and skips unknown roles', () => {
    const state = run([
      {
        type: 'restored',
        sessionId: 's-9',
        messages: [
          { role: 'user', content: 'Hello' },
          { role: 'tool', content: 'ignored' },
          { role: 'assistant', content: 'Hi there' },
        ],
      },
    ]);
    expect(state.sessionId).toBe('s-9');
    expect(state.messages.map((m) => m.content)).toEqual(['Hello', 'Hi there']);
  });

  it('clears the conversation on reset', () => {
    const state = run([
      { type: 'restored', sessionId: 's-9', messages: [{ role: 'user', content: 'Hello' }] },
      { type: 'reset' },
    ]);
    expect(state.sessionId).toBeNull();
    expect(state.messages).toEqual([]);
  });
});
