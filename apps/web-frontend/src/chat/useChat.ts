import { useCallback, useEffect, useReducer, useRef } from 'react';
import { endpoints } from '../api/endpoints';
import { streamChat } from '../api/chat';
import { ApiError } from '../api/http';
import { chatReducer, initialChatState } from './chatState';

export const CHAT_SESSION_KEY = 'hw.chat.sessionId';

export function useChat(token: string | null) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const sessionRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(CHAT_SESSION_KEY);
    if (!token || !stored) return;
    const controller = new AbortController();
    endpoints
      .chatSession(token, stored, controller.signal)
      .then((session) => {
        if (sessionRef.current !== null) return;
        sessionRef.current = session.sessionId;
        dispatch({ type: 'restored', sessionId: session.sessionId, messages: session.messages });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 404) {
          window.sessionStorage.removeItem(CHAT_SESSION_KEY);
        }
      });
    return () => controller.abort();
  }, [token]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!token || !message || abortRef.current) return;

      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: 'send', text: message });

      try {
        await streamChat({
          message,
          sessionId: sessionRef.current ?? undefined,
          token,
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === 'session') {
              sessionRef.current = event.sessionId;
              window.sessionStorage.setItem(CHAT_SESSION_KEY, event.sessionId);
            }
            dispatch({ type: 'event', event });
          },
        });
        dispatch({ type: 'finished' });
      } catch (err) {
        if (controller.signal.aborted) {
          dispatch({ type: 'finished' });
        } else if (err instanceof ApiError && err.status === 404 && sessionRef.current) {
          sessionRef.current = null;
          window.sessionStorage.removeItem(CHAT_SESSION_KEY);
          dispatch({
            type: 'failed',
            message: 'That conversation is no longer available. Send your message again to start a new one.',
          });
        } else {
          dispatch({ type: 'failed', message: err instanceof ApiError ? err.message : 'Something went wrong. Try again.' });
        }
      } finally {
        abortRef.current = null;
      }
    },
    [token],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    sessionRef.current = null;
    window.sessionStorage.removeItem(CHAT_SESSION_KEY);
    dispatch({ type: 'reset' });
  }, []);

  return { state, send, stop, newChat };
}
