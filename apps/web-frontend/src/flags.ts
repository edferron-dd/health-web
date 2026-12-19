import { DatadogProvider, withTimeout } from '@datadog/openfeature-browser';
import { InMemoryProvider, OpenFeature, type EvaluationContext } from '@openfeature/react-sdk';
import type { ObservabilityEnv } from './observability';

/** Claims pages, nav link and dashboard card. The Member API checks the same flag on /members/me/claims. */
export const CLAIMS_FLAG = 'claims-feature';

export interface FeatureFlagEnv extends ObservabilityEnv {
  /** Comma-separated flags turned on locally, with no Datadog provider (mock server, tests, local dev). */
  VITE_FEATURE_FLAGS_ENABLED?: string;
}

export type FlagSource = 'datadog' | 'local' | 'none';

const ANONYMOUS: EvaluationContext = { targetingKey: 'anonymous', signed_in: false };

/**
 * Registers the flag provider. Deployed builds use Datadog Feature Flags (the same application id and client
 * token as RUM, so evaluations appear on RUM sessions). VITE_FEATURE_FLAGS_ENABLED switches to a local list.
 * With neither, every flag reads its default (off).
 */
export function initFeatureFlags(env: FeatureFlagEnv = import.meta.env, context: EvaluationContext = ANONYMOUS): FlagSource {
  const local = env.VITE_FEATURE_FLAGS_ENABLED?.trim();
  if (local) {
    const flags = Object.fromEntries(
      local
        .split(',')
        .map((flag) => flag.trim())
        .filter(Boolean)
        .map((flag) => [flag, { variants: { on: true, off: false }, defaultVariant: 'on', disabled: false }]),
    );
    void OpenFeature.setProvider(new InMemoryProvider(flags), context);
    return 'local';
  }

  const applicationId = env.VITE_DD_APPLICATION_ID;
  const clientToken = env.VITE_DD_CLIENT_TOKEN;
  if (!applicationId || !clientToken) return 'none';

  const provider = new DatadogProvider({
    applicationId,
    clientToken,
    site: env.VITE_DD_SITE || 'datadoghq.com',
    env: env.VITE_DD_ENV || 'demo',
    service: env.VITE_DD_SERVICE || 'healthweb-web',
    version: env.VITE_DD_VERSION || '0.0.0',
    // A slow flag service must not hold the page: give up after 5 s and keep the defaults.
    flagConfigurationFetch: withTimeout(globalThis.fetch.bind(globalThis), 5_000),
  });
  void OpenFeature.setProvider(provider, context);
  return 'datadog';
}

export interface FlagUser {
  memberId: number;
  email: string;
}

/**
 * Targets flags at the signed-in member. The targeting key is the member id, the key the Member API uses,
 * so the browser and the API agree on the member's variant.
 */
export function setFeatureFlagUser(user: FlagUser | null): Promise<void> {
  return OpenFeature.setContext(
    user ? { targetingKey: String(user.memberId), member_id: user.memberId, email: user.email, signed_in: true } : ANONYMOUS,
  );
}

/** Evaluation context for startup, so a reloaded signed-in page asks for the member's flags straight away. */
export function initialFlagContext(user: FlagUser | null): EvaluationContext {
  return user ? { targetingKey: String(user.memberId), member_id: user.memberId, email: user.email, signed_in: true } : ANONYMOUS;
}
