'use client';

import { SessionProvider } from 'next-auth/react';
import { SWRConfig } from 'swr';
import { SuspendedAccountWatcher } from '@/components/auth/suspended-account-watcher';
import ClientProviders from '@/components/providers/client-providers';
import { planTermsFrom } from '@/lib/billing/plan-terms-text';
import { PlanTermsProvider } from '@/lib/context/plan-terms-context';
import type { ConsentRecord } from '@/lib/consent/consent';
import type { LocalePreferences } from '@/lib/i18n/locale-resolver';
import type { AppearanceSettings } from '@/lib/appearance/types';
import type { DisplayUsdRates } from '@/lib/country-config';
import type { PublicConfigSeed } from '@/lib/billing/public-config';

/**
 * No next-themes <ThemeProvider> here: AppearanceProvider (inside
 * ClientProviders) owns the <html> light/dark class. next-themes kept its
 * own theme state, seeded from localStorage, and re-applied it in a passive
 * effect AFTER AppearanceProvider's layout effect -- so whenever
 * localStorage and the server-resolved theme disagreed, the page chrome
 * ended up in one theme while components reading `resolvedTheme` (the
 * landing hero image, charts) rendered the other, until a reload.
 */
export function Providers({
  children,
  initialPreferences,
  initialAppearance,
  detectedTimezone,
  initialUsdRates,
  initialConsent,
  initialPublicConfig,
}: {
  children: React.ReactNode;
  initialPreferences?: LocalePreferences;
  initialAppearance?: AppearanceSettings;
  detectedTimezone?: string | null;
  initialUsdRates?: DisplayUsdRates | null;
  initialConsent?: ConsentRecord | null;
  /** SystemConfig prices read on the server, for `useAffiliateConfig()` */
  initialPublicConfig?: PublicConfigSeed | null;
}) {
  return (
    <SWRConfig
      value={{
        fallback: initialPublicConfig
          ? { '/api/config/affiliate': initialPublicConfig }
          : {},
      }}
    >
      <PlanTermsProvider terms={planTermsFrom(initialPublicConfig)}>
        <SessionProvider>
          <SuspendedAccountWatcher />
          <ClientProviders
            initialPreferences={initialPreferences}
            initialAppearance={initialAppearance}
            detectedTimezone={detectedTimezone}
            initialUsdRates={initialUsdRates}
            initialConsent={initialConsent}
          >
            {children}
          </ClientProviders>
        </SessionProvider>
      </PlanTermsProvider>
    </SWRConfig>
  );
}
