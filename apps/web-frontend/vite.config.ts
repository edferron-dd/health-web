import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const DEFAULT_API_BASE = 'http://localhost:8081';

// Routes mirror the ingress paths in docs/03-infra.md. Each service can be pointed at its own
// local port; otherwise everything goes to VITE_API_BASE (the mock server by default).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const base = env.VITE_API_BASE || DEFAULT_API_BASE;
  const pick = (key: string) => env[key] || base;
  const routes: Record<string, string> = {
    '/api/v1/auth': pick('VITE_AUTH_API_URL'),
    '/api/v1/members': pick('VITE_MEMBER_API_URL'),
    '/api/v1/wellness': pick('VITE_MEMBER_API_URL'),
    '/api/v1/providers': pick('VITE_PROVIDER_API_URL'),
    '/api/v1/chat': pick('VITE_CHATBOT_API_URL'),
  };
  const proxy = Object.fromEntries(
    // ws: true lets the Member API WebSocket (/api/v1/members/ws) through the dev proxy.
    Object.entries(routes).map(([path, target]) => [path, { target, changeOrigin: true, ws: true }]),
  );

  return {
    plugins: [react()],
    // Hidden source maps: written for upload to Datadog Error Tracking, but not referenced by the bundle.
    // The Dockerfile uploads them and leaves them out of the image.
    build: { sourcemap: 'hidden' },
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      include: ['src/**/*.test.{ts,tsx}'],
    },
  };
});
