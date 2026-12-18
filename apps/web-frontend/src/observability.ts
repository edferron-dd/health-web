import { datadogLogs } from '@datadog/browser-logs';
import { datadogRum } from '@datadog/browser-rum';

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
let rumEnabled = false;

export function initObservability(env: ObservabilityEnv = import.meta.env): boolean {
  const applicationId = env.VITE_DD_APPLICATION_ID;
  const clientToken = env.VITE_DD_CLIENT_TOKEN;
  if (!applicationId || !clientToken) return false;

  const common = {
    clientToken,
    site: env.VITE_DD_SITE || 'datadoghq.com',
    service: env.VITE_DD_SERVICE || SERVICE,
    env: env.VITE_DD_ENV || 'dev',
    version: env.VITE_DD_VERSION || '0.0.0',
  };

  datadogRum.init({
    ...common,
    applicationId,
    sessionSampleRate: 100,
    // Replay in the dev environment (docs/04-observability.md): the local Vite server or a deploy with DD env "dev".
    sessionReplaySampleRate: env.DEV || common.env === 'dev' ? 100 : 0,
    trackUserInteractions: true,
    trackResources: true,
    trackLongTasks: true,
    defaultPrivacyLevel: 'mask-user-input',
    allowedTracingUrls: [window.location.origin],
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
