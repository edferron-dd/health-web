import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenFeature } from '@openfeature/react-sdk';
import { CLAIMS_FLAG, initFeatureFlags, initialFlagContext, setFeatureFlagUser } from './flags';

afterEach(async () => {
  vi.unstubAllGlobals();
  await OpenFeature.clearProviders();
  await OpenFeature.setContext({});
});

describe('initFeatureFlags', () => {
  it('turns on the listed flags locally', async () => {
    expect(initFeatureFlags({ VITE_FEATURE_FLAGS_ENABLED: ` ${CLAIMS_FLAG} , other ` })).toBe('local');
    const client = OpenFeature.getClient();
    await OpenFeature.setProviderAndWait(OpenFeature.getProvider());
    expect(client.getBooleanValue(CLAIMS_FLAG, false)).toBe(true);
    expect(client.getBooleanValue('other', false)).toBe(true);
    expect(client.getBooleanValue('unlisted', false)).toBe(false);
  });

  it('leaves every flag at its default without credentials', () => {
    expect(initFeatureFlags({})).toBe('none');
    expect(OpenFeature.getClient().getBooleanValue(CLAIMS_FLAG, false)).toBe(false);
  });

  it('uses the Datadog provider when RUM credentials are set', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 503 })),
    );
    expect(initFeatureFlags({ VITE_DD_APPLICATION_ID: 'app', VITE_DD_CLIENT_TOKEN: 'pub' })).toBe('datadog');
    expect(OpenFeature.getProvider().metadata.name).not.toBe('No-op Provider');
  });
});

describe('flag context', () => {
  it('targets the signed-in member by member id', async () => {
    await setFeatureFlagUser({ memberId: 8, email: 'member@example.com' });
    expect(OpenFeature.getContext()).toEqual({ targetingKey: '8', member_id: 8, email: 'member@example.com', signed_in: true });
    await setFeatureFlagUser(null);
    expect(OpenFeature.getContext()).toEqual({ targetingKey: 'anonymous', signed_in: false });
  });

  it('builds the startup context from the session', () => {
    expect(initialFlagContext(null)).toEqual({ targetingKey: 'anonymous', signed_in: false });
    expect(initialFlagContext({ memberId: 1, email: 'a@b.c' }).targetingKey).toBe('1');
  });
});
