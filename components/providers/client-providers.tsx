'use client';

import React, { Suspense } from 'react';
import { ThemeSync } from '@/components/theme-sync';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  defaultPreferences,
  type LocalePreferences,
} from '@/lib/i18n/locale-resolver';
import { AppearanceProvider } from '@/components/providers/appearance-provider';
import { AppearanceSettings } from '@/lib/appearance/types';
import type { DisplayUsdRates } from '@/lib/country-config';
import { SupportChatProvider } from '@/components/chat-widget/chat-context';
import { FloatingChatTrigger } from '@/components/chat-widget/floating-chat-trigger';
import { SupportChatWidget } from '@/components/chat-widget/support-chat-widget';
import { ConsentBanner } from '@/components/consent/consent-banner';
import { ConsentProvider } from '@/components/consent/consent-provider';
import { CookieSettingsModal } from '@/components/consent/cookie-settings-modal';
import { SiteAnalytics } from '@/components/consent/site-analytics';
import { PendingCodePrompt } from '@/components/reseller/pending-code-prompt';
import { MetaPixelTracker } from '@/components/tracking/meta-pixel';
import type { ConsentRecord } from '@/lib/consent/consent';

/**
 * Support-chat widget mounted site-wide (Session 14-2, Decision 4). If
 * NEXT_PUBLIC_SOCKET_CHAT_URL is unset, lib/socket-client.ts's
 * chatSocketManager degrades to its existing canned-response generator
 * rather than throwing -- zero-downtime rollback is unsetting that one
 * env var (Session 14-2's own rollback invariant).
 */
export default function ClientProviders({
  children,
  initialPreferences = defaultPreferences,
  initialAppearance,
  detectedTimezone,
  initialUsdRates,
  initialConsent,
}: {
  children: React.ReactNode;
  initialPreferences?: LocalePreferences;
  initialAppearance?: AppearanceSettings;
  detectedTimezone?: string | null;
  initialUsdRates?: DisplayUsdRates | null;
  initialConsent?: ConsentRecord | null;
}) {
  return (
    <LocaleProvider
      initialPreferences={initialPreferences}
      detectedTimezone={detectedTimezone}
      initialUsdRates={initialUsdRates}
    >
      <AppearanceProvider initialSettings={initialAppearance}>
        <Suspense fallback={null}>
          <ThemeSync />
        </Suspense>
        <ConsentProvider initialConsent={initialConsent}>
          {/* first in the page, so a keyboard user meets the choice first (TA-T2) */}
          <ConsentBanner />
          <SupportChatProvider>
            {children}
            <FloatingChatTrigger />
            <SupportChatWidget />
          </SupportChatProvider>
          <PendingCodePrompt />
          <CookieSettingsModal />
          <SiteAnalytics />
          {/* inert until marketing consent (TA-T3) */}
          <MetaPixelTracker />
        </ConsentProvider>
      </AppearanceProvider>
    </LocaleProvider>
  );
}
