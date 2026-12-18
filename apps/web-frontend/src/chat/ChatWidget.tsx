import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useChat } from './useChat';
import { toolLabel, type ChatBubble, type ToolChip } from './chatState';

const SUGGESTIONS = [
  'Find a dentist near ZIP 55374',
  'Show my ID card',
  'What wellness programs are available?',
];

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const { token } = useAuth();
  const { state, send, stop, newChat } = useChat(token);
  const [draft, setDraft] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [state.messages]);

  const close = () => {
    setOpen(false);
    fabRef.current?.focus();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state.streaming || !draft.trim()) return;
    const text = draft;
    setDraft('');
    void send(text);
  };

  const pendingAssistant = state.streaming ? state.messages[state.messages.length - 1] : undefined;
  const showTyping = pendingAssistant?.role === 'assistant' && pendingAssistant.content === '' && pendingAssistant.chips.length === 0;

  return (
    <div className="chat-widget">
      <button
        ref={fabRef}
        type="button"
        className="chat-fab"
        aria-expanded={open}
        aria-controls="chat-panel"
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? 'Close chat' : 'Ask HealthWeb'}
      </button>

      {open && (
        <section
          id="chat-panel"
          role="dialog"
          aria-labelledby="chat-title"
          className="chat-panel"
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
        >
          <header className="chat-panel__header">
            <h2 id="chat-title">HealthWeb assistant</h2>
            <div className="chat-panel__actions">
              <button type="button" className="btn btn--secondary btn--small" onClick={newChat}>
                New chat
              </button>
              <button type="button" className="btn btn--secondary btn--small" onClick={close} aria-label="Close chat">
                ×
              </button>
            </div>
          </header>

          <div ref={logRef} role="log" aria-live="polite" aria-label="Conversation" className="chat-log">
            {state.messages.length === 0 && (
              <div className="chat-suggestions">
                <p>Ask about providers, your ID card, or wellness programs.</p>
                {SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion} type="button" className="chip" onClick={() => void send(suggestion)}>
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
            {state.messages.map((message) => (
              <MessageBubble key={message.id} message={message} />
            ))}
            {showTyping && (
              <p className="typing" role="status" aria-label="Assistant is typing">
                <span /><span /><span />
              </p>
            )}
          </div>

          {state.error && <p role="alert" className="alert alert--error chat-error">{state.error}</p>}

          <form className="chat-form" onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor="chat-input">Message</label>
            <input
              ref={inputRef}
              id="chat-input"
              type="text"
              value={draft}
              placeholder="Ask a question"
              autoComplete="off"
              maxLength={2000}
              onChange={(event) => setDraft(event.target.value)}
            />
            {state.streaming ? (
              <button type="button" className="btn btn--secondary" onClick={stop}>Stop</button>
            ) : (
              <button type="submit" className="btn btn--primary" disabled={!draft.trim()}>Send</button>
            )}
          </form>
        </section>
      )}
    </div>
  );
}

function MessageBubble({ message }: { message: ChatBubble }) {
  return (
    <div className={`chat-bubble chat-bubble--${message.role}`}>
      <span className="sr-only">{message.role === 'user' ? 'You: ' : 'Assistant: '}</span>
      {message.content}
      {message.chips.length > 0 && (
        <div className="chat-chips">
          {message.chips.map((chip) => (
            <ToolChipView key={chip.id} chip={chip} />
          ))}
        </div>
      )}
    </div>
  );
}

function ToolChipView({ chip }: { chip: ToolChip }) {
  const label = toolLabel(chip.name);
  const text =
    chip.status === 'started' ? `${label}…` : chip.status === 'completed' ? `${label} ✓` : `${label} failed`;
  return <span className={`chip chip--tool chip--${chip.status}`}>{text}</span>;
}
