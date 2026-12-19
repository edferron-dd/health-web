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
  VITE_DD_REMOTE_CONFIGURATION_ID?: string;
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

  const remoteConfigurationId = env.VITE_DD_REMOTE_CONFIGURATION_ID?.trim();
  datadogRum.init({
    ...common,
    applicationId,
    // RUM SDK settings managed in Datadog. The SDK applies the cached copy on load and refreshes it in
    // the background, so a slow or missing remote configuration never blocks the page.
    ...(remoteConfigurationId ? { remoteConfiguration: { id: remoteConfigurationId } } : {}),
    sessionSampleRate: 100,
    // Replay outside production (docs/04-observability.md): the local Vite server or a dev/demo deploy.
    sessionReplaySampleRate: env.DEV || REPLAY_ENVS.has(common.env) ? 100 : 0,
    trackUserInteractions: true,
    trackResources: true,
    trackLongTasks: true,
    defaultPrivacyLevel: 'mask-user-input',
    // Sends Datadog and W3C trace headers on same-origin API calls, so each RUM resource links to its
    // backend trace, and through the chatbot trace to its LLM Observability spans.
    allowedTracingUrls: [
      {
        match: window.location.origin,
        propagatorTypes: ['datadog', 'tracecontext'],
      },
    ],
    traceSampleRate: 100,
    // React integration: one RUM view per matched route (see App.tsx) and React render errors.
    plugins: [reactPlugin({ router: true })],
  });
  datadogLogs.init({
    ...common,
    sessionSampleRate: 100,
    forwardErrorsToLogs: true,
    // The SDK only sends its own statuses, so verbose logs go out at debug and are given the
    // "verbose" status here, just before sending. Datadog maps a "verbose" status to debug severity.
    beforeSend: (event) => {
      if (event[VERBOSE_MARKER]) {
        delete event[VERBOSE_MARKER];
        (event as { status: string }).status = VERBOSE_STATUS;
      }
      return true;
    },
  });
  // Verbose: every status the SDK knows is sent, including debug.
  datadogLogs.logger.setLevel('debug');
  rumEnabled = true;
  return true;
}

export const VERBOSE_STATUS = 'verbose';
const VERBOSE_MARKER = 'hw_verbose';

export interface ObservabilityUser {
  memberId: number;
  /** The sign-in username: the member's email. */
  email: string;
  firstName?: string;
  lastName?: string;
}

/** Sets (or, with null, clears) the RUM user. Logs carry the same user, so they join the RUM session. */
export function setObservabilityUser(user: ObservabilityUser | null): void {
  if (!rumEnabled) return;
  if (user === null) {
    datadogRum.clearUser();
    datadogLogs.clearUser();
    return;
  }
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
  const rumUser = {
    id: String(user.memberId),
    email: user.email,
    name,
    username: user.email,
  };
  datadogRum.setUser(rumUser);
  datadogLogs.setUser(rumUser);
}

// ---------- Error tracking ----------
// Uncaught errors, unhandled rejections, console errors and React render errors (ErrorBoundary) reach
// RUM Error Tracking on their own. This reports errors the app catches and shows to the member.

export function reportError(error: unknown, context: object = {}): void {
  if (!rumEnabled) return;
  datadogRum.addError(error instanceof Error ? error : new Error(String(error)), context);
}

// ---------- Logging ----------

export type LoginOutcome = 'attempt' | 'success' | 'failure';

/** Login events: auth.login.attempt (info), auth.login.success (info), auth.login.failure (warn). */
export function logLogin(outcome: LoginOutcome, username: string, context: object = {}): void {
  if (!rumEnabled) return;
  const message = `auth.login.${outcome}`;
  const fields = {
    event: { name: message, outcome },
    usr: { username },
    ...context,
  };
  if (outcome === 'failure') datadogLogs.logger.warn(message, fields);
  else datadogLogs.logger.info(message, fields);
  datadogRum.addAction(message, { username, ...context });
}

export function logEvent(message: string, context: object = {}, status: 'info' | 'warn' | 'error' = 'info'): void {
  if (!rumEnabled) return;
  datadogLogs.logger.log(message, { event: { name: message }, ...context }, status);
}

/** Logs a RUM view change with the "verbose" status. */
export function logViewChange(view: { path: string; name?: string; previousPath?: string | null }): void {
  if (!rumEnabled) return;
  datadogLogs.logger.debug(`rum.view.change ${view.path}`, {
    [VERBOSE_MARKER]: true,
    event: { name: 'rum.view.change' },
    view: {
      url_path: view.path,
      name: view.name ?? view.path,
      previous_url_path: view.previousPath ?? null,
    },
  });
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
  datadogRum.startResource(url, {
    resourceKey: key,
    method,
    type: 'other',
    context: { transport: 'websocket', ...context },
  });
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
  datadogRum.addError(new Error(message), {
    transport: 'websocket',
    ...context,
  });
}
