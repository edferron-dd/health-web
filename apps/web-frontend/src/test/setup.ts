import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { clearSession } from '../api/session-store';
import { FetchBackedWebSocket } from './fetchBackedWebSocket';

beforeEach(() => {
  FetchBackedWebSocket.instances.length = 0;
  vi.stubGlobal('WebSocket', FetchBackedWebSocket);
});

afterEach(async () => {
  cleanup();
  // Imported lazily so test files that mock observability load it with their mocks first.
  const { memberSocket } = await import('../api/memberSocket');
  memberSocket.close();
  clearSession();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});
