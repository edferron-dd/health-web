import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useChat } from './useChat';
import { toolLabel, type ChatBubble, type ToolChip } from './chatState';

const SUGGESTIONS = [
  { icon: '🦷', text: 'Find a dentist near ZIP 55374' },
  { icon: '🪪', text: 'Show my ID card' },
  { icon: '🏃', text: 'What wellness programs are available?' },
];

function ChatIcon() {
  return (
    <svg className="chat-fab__icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path d="M4 5h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" fill="currentColor" />
      <path d="M11 8h2v2h2v2h-2v2h-2v-2H9v-2h2V8Z" fill="var(--dd-purple)" />
    </svg>
  );
}

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const { token, session } = useAuth();
  const signedIn = Boolean(session);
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
        className={`chat-fab${open ? ' chat-fab--open' : ''}`}
        aria-expanded={open}
        aria-controls="chat-panel"
        onClick={() => (open ? close() : setOpen(true))}
      >
        {open ? <span aria-hidden="true" className="chat-fab__close">×</span> : <ChatIcon />}
        <span className="chat-fab__label">{open ? 'Close chat' : 'Ask HealthWeb'}</span>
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
            <img className="chat-panel__avatar" src="/assets/illustrations/chat-avatar.svg" alt="" width="40" height="40" />
            <div className="chat-panel__title">
              <h2 id="chat-title">HealthWeb assistant</h2>
              <p className="chat-panel__status"><span className="status-dot" aria-hidden="true" /> Online · AI assistant</p>
            </div>
            <div className="chat-panel__actions">
              {signedIn && (
                <button type="button" className="btn btn--ghost btn--small" onClick={newChat}>
                  New chat
                </button>
              )}
              <button type="button" className="btn btn--ghost btn--small btn--icon" onClick={close} aria-label="Close chat">
                ×
              </button>
            </div>
          </header>

          {!signedIn ? (
            <div className="chat-signin">
              <img src="/assets/illustrations/chat-avatar.svg" alt="" width="72" height="72" />
              <h3>Hi! I can help with your plan.</h3>
              <p>
                Sign in so I can look up your ID card, find in-network providers near you, and enroll you in wellness
                programs.
              </p>
              <div className="chat-signin__actions">
                <Link to="/login" className="btn btn--primary" onClick={() => setOpen(false)}>Sign in to chat</Link>
                <Link to="/register" className="btn btn--secondary" onClick={() => setOpen(false)}>Create an account</Link>
              </div>
            </div>
          ) : (
          <>

          <div ref={logRef} role="log" aria-live="polite" aria-label="Conversation" className="chat-log">
            {state.messages.length === 0 && (
              <div className="chat-suggestions">
                <div className="chat-bubble chat-bubble--assistant chat-bubble--intro">
                  Hi there 👋 I can find providers, show your ID card, or help with wellness programs. Try one of these:
                </div>
                {SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion.text} type="button" className="chip chip--suggestion" onClick={() => void send(suggestion.text)}>
                    <span aria-hidden="true">{suggestion.icon}</span> {suggestion.text}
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
          </>
          )}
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
