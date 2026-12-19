import { beforeEach, describe, expect, it, vi } from 'vitest';

const rum = vi.hoisted(() => ({
  init: vi.fn(),
  setUser: vi.fn(),
  clearUser: vi.fn(),
  startResource: vi.fn(),
  stopResource: vi.fn(),
  addAction: vi.fn(),
  addError: vi.fn(),
}));
const reactPlugin = vi.hoisted(() => vi.fn(() => ({ name: 'react' })));
const logs = vi.hoisted(() => ({
  init: vi.fn(),
  setUser: vi.fn(),
  clearUser: vi.fn(),
  logger: {
    setLevel: vi.fn(),
    log: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock('@datadog/browser-rum', () => ({ datadogRum: rum }));
vi.mock('@datadog/browser-logs', () => ({ datadogLogs: logs }));
vi.mock('@datadog/browser-rum-react', () => ({ reactPlugin }));

import {
  initObservability,
  logEvent,
  logLogin,
  reportError,
  logViewChange,
  setObservabilityUser,
  startSocketResource,
  stopSocketResource,
} from './observability';

const CONFIGURED = {
  VITE_DD_APPLICATION_ID: 'app-id',
  VITE_DD_CLIENT_TOKEN: 'client-token',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('initObservability', () => {
  it('skips RUM and logs when VITE_DD_* credentials are absent', () => {
    expect(initObservability({ DEV: false })).toBe(false);
    expect(rum.init).not.toHaveBeenCalled();
    expect(logs.init).not.toHaveBeenCalled();
  });

  it('skips when only the application id is set', () => {
    expect(initObservability({ VITE_DD_APPLICATION_ID: 'app' })).toBe(false);
    expect(rum.init).not.toHaveBeenCalled();
  });

  it('initializes RUM and logs with unified service tags when configured', () => {
    const enabled = initObservability({
      VITE_DD_APPLICATION_ID: 'app-id',
      VITE_DD_CLIENT_TOKEN: 'client-token',
      VITE_DD_ENV: 'prod',
      VITE_DD_VERSION: '1.2.3',
      DEV: false,
    });
    expect(enabled).toBe(true);
    expect(rum.init).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: 'app-id',
        clientToken: 'client-token',
        service: 'healthweb-web',
        env: 'prod',
        version: '1.2.3',
        sessionReplaySampleRate: 0,
        traceSampleRate: 100,
        plugins: [{ name: 'react' }],
        allowedTracingUrls: [
          {
            match: window.location.origin,
            propagatorTypes: ['datadog', 'tracecontext'],
          },
        ],
        defaultPrivacyLevel: 'mask-user-input',
      }),
    );
    expect(logs.init).toHaveBeenCalledWith(
      expect.objectContaining({
        service: 'healthweb-web',
        forwardErrorsToLogs: true,
      }),
    );
  });

  it.each(['dev', 'demo'])('records session replay in the %s environment of a production build', (ddEnv) => {
    initObservability({
      VITE_DD_APPLICATION_ID: 'app-id',
      VITE_DD_CLIENT_TOKEN: 'client-token',
      VITE_DD_ENV: ddEnv,
      DEV: false,
    });
    expect(rum.init).toHaveBeenCalledWith(expect.objectContaining({ env: ddEnv, sessionReplaySampleRate: 100 }));
  });

  it('sets the RUM and logs user with the sign-in username after login', () => {
    initObservability(CONFIGURED);
    setObservabilityUser({
      memberId: 7,
      email: 'alex@example.com',
      firstName: 'Alex',
      lastName: 'Rivera',
    });
    const user = {
      id: '7',
      email: 'alex@example.com',
      name: 'Alex Rivera',
      username: 'alex@example.com',
    };
    expect(rum.setUser).toHaveBeenCalledWith(user);
    expect(logs.setUser).toHaveBeenCalledWith(user);
    setObservabilityUser(null);
    expect(rum.clearUser).toHaveBeenCalledTimes(1);
    expect(logs.clearUser).toHaveBeenCalledTimes(1);
  });

  it('sends every log level, down to debug', () => {
    initObservability(CONFIGURED);
    expect(logs.logger.setLevel).toHaveBeenCalledWith('debug');
  });

  it('logs login attempts, successes and failures', () => {
    initObservability(CONFIGURED);
    logLogin('attempt', 'alex@example.com');
    logLogin('success', 'alex@example.com', { member_id: 7 });
    logLogin('failure', 'alex@example.com', { http: { status_code: 401 } });
    expect(logs.logger.info).toHaveBeenCalledWith(
      'auth.login.attempt',
      expect.objectContaining({
        usr: { username: 'alex@example.com' },
        event: { name: 'auth.login.attempt', outcome: 'attempt' },
      }),
    );
    expect(logs.logger.info).toHaveBeenCalledWith('auth.login.success', expect.objectContaining({ member_id: 7 }));
    expect(logs.logger.warn).toHaveBeenCalledWith('auth.login.failure', expect.objectContaining({ http: { status_code: 401 } }));
    expect(rum.addAction).toHaveBeenCalledWith('auth.login.failure', expect.objectContaining({ username: 'alex@example.com' }));
  });

  it('logs app events with the given status', () => {
    initObservability(CONFIGURED);
    logEvent('appointment.scheduled', { appointment: { id: 3 } });
    expect(logs.logger.log).toHaveBeenCalledWith(
      'appointment.scheduled',
      { event: { name: 'appointment.scheduled' }, appointment: { id: 3 } },
      'info',
    );
  });

  it('logs view changes and sends them with the verbose status', () => {
    initObservability(CONFIGURED);
    logViewChange({ path: '/appointments', previousPath: '/' });
    const [message, context] = logs.logger.debug.mock.calls[0];
    expect(message).toBe('rum.view.change /appointments');
    expect(context).toMatchObject({
      view: { url_path: '/appointments', previous_url_path: '/' },
    });

    const { beforeSend } = logs.init.mock.calls[0][0];
    const event = { message, status: 'debug', ...context };
    expect(beforeSend(event)).toBe(true);
    expect(event.status).toBe('verbose');
    expect(event).not.toHaveProperty('hw_verbose');

    const other = { message: 'x', status: 'info' };
    beforeSend(other);
    expect(other.status).toBe('info');
  });

  it('loads the RUM remote configuration when an id is set', () => {
    initObservability({ ...CONFIGURED, VITE_DD_REMOTE_CONFIGURATION_ID: ' rc-id ' });
    expect(rum.init).toHaveBeenCalledWith(expect.objectContaining({ remoteConfiguration: { id: 'rc-id' } }));
  });

  it('leaves remote configuration off without an id', () => {
    initObservability(CONFIGURED);
    expect(rum.init.mock.calls[0][0]).not.toHaveProperty('remoteConfiguration');
  });

  it('reports caught errors to RUM Error Tracking', () => {
    initObservability(CONFIGURED);
    const error = new Error('boom');
    reportError(error, { source: 'react-query' });
    reportError('text failure');
    expect(rum.addError).toHaveBeenCalledWith(error, { source: 'react-query' });
    expect(rum.addError).toHaveBeenLastCalledWith(new Error('text failure'), {});
  });

  it('enables the React plugin with router views', () => {
    initObservability({
      VITE_DD_APPLICATION_ID: 'app-id',
      VITE_DD_CLIENT_TOKEN: 'client-token',
    });
    expect(reactPlugin).toHaveBeenCalledWith({ router: true });
  });

  it('records WebSocket requests as RUM resources carrying their APM trace ids', () => {
    initObservability({
      VITE_DD_APPLICATION_ID: 'app-id',
      VITE_DD_CLIENT_TOKEN: 'client-token',
    });
    startSocketResource('k1', 'ws://h/api/v1/members/me', 'GET', {
      websocket: { message_id: '1' },
    });
    stopSocketResource('k1', 'ws://h/api/v1/members/me', 200, 42, {
      traceId: '11',
      spanId: '22',
    });

    expect(rum.startResource).toHaveBeenCalledWith('ws://h/api/v1/members/me', {
      resourceKey: 'k1',
      method: 'GET',
      type: 'other',
      context: { transport: 'websocket', websocket: { message_id: '1' } },
    });
    expect(rum.stopResource).toHaveBeenCalledWith('ws://h/api/v1/members/me', {
      resourceKey: 'k1',
      statusCode: 200,
      size: 42,
      tracing: { traceId: '11', spanId: '22', rulePsr: 1 },
    });
  });
});
