import { datadogLogs } from '@datadog/browser-logs';
import { datadogRum } from '@datadog/browser-rum';
import { reactPlugin } from '@datadog/browser-rum-react';

export interface ObservabilityEnv {
  VITE_DD_APPLICATION_ID?: string;
  VITE_DD_CLIENT_TOKEN?: string;
  VITE_DD_SITE?: string;
  VITE_DD_ENV?: string;
  VITE_DD_SERVICE?: string;
  VITE_DD_VERSION?: string;
  DEV?: boolean;
}

const SERVICE = 'healthweb-web';
const REPLAY_ENVS = new Set(['dev', 'demo']);
let rumEnabled = false;

export function initObservability(env: ObservabilityEnv = import.meta.env): boolean {
  const applicationId = env.VITE_DD_APPLICATION_ID;
  const clientToken = env.VITE_DD_CLIENT_TOKEN;
  if (!applicationId || !clientToken) return false;

  const common = {
    clientToken,
    site: env.VITE_DD_SITE || 'datadoghq.com',
    service: env.VITE_DD_SERVICE || SERVICE,
    env: env.VITE_DD_ENV || 'demo',
    version: env.VITE_DD_VERSION || '0.0.0',
  };

  datadogRum.init({
    ...common,
    applicationId,
    sessionSampleRate: 100,
    // Replay outside production (docs/04-observability.md): the local Vite server or a dev/demo deploy.
    sessionReplaySampleRate: env.DEV || REPLAY_ENVS.has(common.env) ? 100 : 0,
    trackUserInteractions: true,
    trackResources: true,
    trackLongTasks: true,
    defaultPrivacyLevel: 'mask-user-input',
    // Sends Datadog and W3C trace headers on same-origin API calls, so each RUM resource links to its
    // backend trace, and through the chatbot trace to its LLM Observability spans.
    allowedTracingUrls: [{ match: window.location.origin, propagatorTypes: ['datadog', 'tracecontext'] }],
    traceSampleRate: 100,
    // React integration: one RUM view per matched route (see App.tsx) and React render errors.
    plugins: [reactPlugin({ router: true })],
  });
  datadogLogs.init({
    ...common,
    sessionSampleRate: 100,
    forwardErrorsToLogs: true,
  });
  rumEnabled = true;
  return true;
}

export function setObservabilityUser(memberId: number | null): void {
  if (!rumEnabled) return;
  if (memberId === null) {
    datadogRum.clearUser();
    return;
  }
  datadogRum.setUser({ id: String(memberId) });
}

// ---------- WebSocket tracking ----------
// The SDK instruments fetch and XHR but not WebSocket frames. The Member API socket
// (src/api/memberSocket.ts) reports each request as a manual RUM resource that carries the APM trace
// id it sent to the server, so the resource links to its backend trace like a fetch call would.
// Connection lifecycle shows up as actions, and failures as errors.

export interface SocketTraceIds {
  /** Decimal 64-bit ids, the format RUM stores in _dd.trace_id / _dd.span_id. */
  traceId: string;
  spanId: string;
}

export function startSocketResource(key: string, url: string, method: string, context: object): void {
  if (!rumEnabled) return;
  datadogRum.startResource(url, { resourceKey: key, method, type: 'other', context: { transport: 'websocket', ...context } });
}

export function stopSocketResource(key: string, url: string, statusCode: number, size: number, trace?: SocketTraceIds): void {
  if (!rumEnabled) return;
  datadogRum.stopResource(url, {
    resourceKey: key,
    statusCode,
    size,
    tracing: trace ? { traceId: trace.traceId, spanId: trace.spanId, rulePsr: 1 } : undefined,
  });
}

export function trackSocketEvent(name: 'websocket.open' | 'websocket.close', context: object): void {
  if (!rumEnabled) return;
  datadogRum.addAction(name, { transport: 'websocket', ...context });
}

export function trackSocketError(message: string, context: object): void {
  if (!rumEnabled) return;
  datadogRum.addError(new Error(message), { transport: 'websocket', ...context });
}
