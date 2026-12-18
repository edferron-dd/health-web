import { beforeEach, describe, expect, it, vi } from 'vitest';

const rum = vi.hoisted(() => ({ init: vi.fn(), setUser: vi.fn(), clearUser: vi.fn() }));
const logs = vi.hoisted(() => ({ init: vi.fn() }));

vi.mock('@datadog/browser-rum', () => ({ datadogRum: rum }));
vi.mock('@datadog/browser-logs', () => ({ datadogLogs: logs }));

import { initObservability, setObservabilityUser } from './observability';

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
        allowedTracingUrls: [{ match: window.location.origin, propagatorTypes: ['datadog', 'tracecontext'] }],
        defaultPrivacyLevel: 'mask-user-input',
      }),
    );
    expect(logs.init).toHaveBeenCalledWith(expect.objectContaining({ service: 'healthweb-web', forwardErrorsToLogs: true }));
  });

  it.each(['dev', 'demo'])('records session replay in the %s environment of a production build', (ddEnv) => {
    initObservability({ VITE_DD_APPLICATION_ID: 'app-id', VITE_DD_CLIENT_TOKEN: 'client-token', VITE_DD_ENV: ddEnv, DEV: false });
    expect(rum.init).toHaveBeenCalledWith(expect.objectContaining({ env: ddEnv, sessionReplaySampleRate: 100 }));
  });

  it('sets only the member id as the RUM user once enabled', () => {
    initObservability({ VITE_DD_APPLICATION_ID: 'app-id', VITE_DD_CLIENT_TOKEN: 'client-token' });
    setObservabilityUser(7);
    expect(rum.setUser).toHaveBeenCalledWith({ id: '7' });
    setObservabilityUser(null);
    expect(rum.clearUser).toHaveBeenCalledTimes(1);
  });
});
