import type { ReactNode } from 'react';
import { ProviderStatus, useBooleanFlagValue, useOpenFeatureClientStatus } from '@openfeature/react-sdk';
import { CLAIMS_FLAG } from '../flags';
import { NotFoundPage } from '../pages/NotFoundPage';

/** True when the claims-feature flag is on for this visitor. Off until the flag provider answers. */
export function useClaimsEnabled(): boolean {
  return useBooleanFlagValue(CLAIMS_FLAG, false);
}

/**
 * Renders the page only while the flag is on. While the provider is still loading (or reloading after sign-in)
 * it shows a status line rather than a 404, so a deep link does not flash "not found".
 */
export function RequireFlag({ flag, children }: { flag: string; children: ReactNode }) {
  const status = useOpenFeatureClientStatus();
  const enabled = useBooleanFlagValue(flag, false);
  if (status === ProviderStatus.NOT_READY || status === ProviderStatus.RECONCILING) {
    return <p role="status">Loading…</p>;
  }
  return enabled ? <>{children}</> : <NotFoundPage />;
}
