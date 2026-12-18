import type { ChatEvent } from '../api/chat';

export type ToolStatus = 'started' | 'completed' | 'failed';

export interface ToolChip {
  id: number;
  name: string;
  status: ToolStatus;
}

export interface ChatBubble {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  chips: ToolChip[];
}

export interface ChatState {
  sessionId: string | null;
  messages: ChatBubble[];
  streaming: boolean;
  error: string | null;
  nextId: number;
  activeAssistantId: number | null;
}

export type ChatAction =
  | { type: 'restored'; sessionId: string; messages: { role: string; content: string }[] }
  | { type: 'reset' }
  | { type: 'send'; text: string }
  | { type: 'event'; event: ChatEvent }
  | { type: 'failed'; message: string }
  | { type: 'finished' };

export const initialChatState: ChatState = {
  sessionId: null,
  messages: [],
  streaming: false,
  error: null,
  nextId: 1,
  activeAssistantId: null,
};

const TOOL_LABELS: Record<string, string> = {
  get_member_profile: 'Looking up your profile',
  get_id_card: 'Fetching your ID card',
  search_providers: 'Searching providers',
  list_wellness_programs: 'Checking wellness programs',
  enroll_in_wellness_program: 'Updating wellness enrollment',
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? `Running ${name.replace(/_/g, ' ')}`;
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'restored': {
      const messages: ChatBubble[] = [];
      let nextId = state.nextId;
      for (const message of action.messages) {
        if (message.role !== 'user' && message.role !== 'assistant') continue;
        messages.push({ id: nextId++, role: message.role, content: message.content, chips: [] });
      }
      return { ...initialChatState, sessionId: action.sessionId, messages, nextId };
    }

    case 'reset':
      return { ...initialChatState, nextId: state.nextId };

    case 'send': {
      const userId = state.nextId;
      const assistantId = state.nextId + 1;
      return {
        ...state,
        error: null,
        streaming: true,
        activeAssistantId: assistantId,
        nextId: state.nextId + 2,
        messages: [
          ...state.messages,
          { id: userId, role: 'user', content: action.text, chips: [] },
          { id: assistantId, role: 'assistant', content: '', chips: [] },
        ],
      };
    }

    case 'event':
      return applyEvent(state, action.event);

    case 'failed':
      return { ...state, streaming: false, activeAssistantId: null, error: action.message };

    case 'finished':
      return { ...state, streaming: false, activeAssistantId: null };
  }
}

function applyEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case 'session':
      return { ...state, sessionId: event.sessionId };

    case 'token':
      return updateActive(state, (bubble) => ({ ...bubble, content: bubble.content + event.text }));

    case 'tool_call':
      return updateActive(state, (bubble) => {
        if (event.status === 'started') {
          return {
            ...bubble,
            chips: [...bubble.chips, { id: bubble.chips.length, name: event.name, status: 'started' }],
          };
        }
        const index = findLastIndex(bubble.chips, (chip) => chip.name === event.name && chip.status === 'started');
        if (index === -1) return bubble;
        const chips = bubble.chips.slice();
        chips[index] = { ...chips[index], status: event.status };
        return { ...bubble, chips };
      });

    case 'done':
      return { ...state, streaming: false, activeAssistantId: null };

    case 'error':
      return { ...state, streaming: false, activeAssistantId: null, error: event.message };
  }
}

function updateActive(state: ChatState, update: (bubble: ChatBubble) => ChatBubble): ChatState {
  if (state.activeAssistantId === null) return state;
  const index = state.messages.findIndex((message) => message.id === state.activeAssistantId);
  if (index === -1) return state;
  const messages = state.messages.slice();
  messages[index] = update(messages[index]);
  return { ...state, messages };
}

function findLastIndex<T>(items: T[], predicate: (item: T) => boolean): number {
  for (let i = items.length - 1; i >= 0; i--) {
    if (predicate(items[i])) return i;
  }
  return -1;
}
