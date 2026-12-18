import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { clearSession } from '../api/session-store';

afterEach(() => {
  cleanup();
  clearSession();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});
