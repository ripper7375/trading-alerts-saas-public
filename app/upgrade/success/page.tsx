'use client';

/**
 * Upgrade Success Landing Page
 *
 * Stripe redirects the customer back here after a completed Checkout
 * session (successUrl, app/api/checkout/route.ts /
 * money-service/src/stripe/stripe-checkout.controller.ts). The `upgrade`
 * query param is a hint only -- actual PRO status is always confirmed via
 * GET /api/subscription, since Stripe's webhook can take a moment to land
 * and a query param alone can't be trusted.
 *
 * Once PRO shows, a consented visitor's page asks POST /api/tracking/trial,
 * which decides on the server whether this is a trial (order TA-T4).
 *
 * @module app/upgrade/success/page
 */

import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  PartyPopper,
  Check,
  Loader2,
  RefreshCw,
  Bell,
  LineChart,
  BellRing,
} from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Translated, useLocale } from '@/lib/context/locale-context';
import { useConsent } from '@/components/consent/consent-provider';
import {
  hasBrowserConsent,
  isReportableAddress,
} from '@/lib/tracking/browser-gate';
import { buildTrackingContext } from '@/lib/tracking/events';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONSTANTS
//
// Mirrors app/(marketing)/pricing/page.tsx's own PRO_TIER.features list
// (kept as a small local copy rather than importing, since that array
// isn't exported) -- same real product features, not invented copy.
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const UNLOCKED_FEATURES: Array<{
  icon: typeof Bell;
  nameKey: string;
  defaultName: string;
  detailKey: string;
  defaultDetail: string;
}> = [
  {
    icon: Bell,
    nameKey: 'upgrade.feature.active_alerts',
    defaultName: '{maxAlerts} Active Alerts',
    detailKey: 'upgrade.feature.active_alerts_detail',
    defaultDetail: 'Price alerts on XAUUSD M5/M15',
  },
  {
    icon: LineChart,
    nameKey: 'upgrade.feature.drawing_alerts',
    defaultName: 'Drawing Engine Line Alerts',
    detailKey: 'upgrade.feature.drawing_alerts_detail',
    defaultDetail: 'Draw a line, get alerted when price touches it',
  },
  {
    icon: BellRing,
    nameKey: 'alerts.in_app_notifications',
    defaultName: 'In-App Alert Notifications',
    detailKey: 'alerts.in_app_notifications_detail',
    defaultDetail: 'Get notified inside the app when an alert fires',
  },
];

interface SubscriptionState {
  tier: 'FREE' | 'PRO';
  provider: 'STRIPE' | 'DLOCAL' | null;
  planType: string | null;
}

/**
 * Asks the server to record a trial, and repeats on the Pixel only what it says
 * it recorded, under the same id. Silent: the page never depends on it.
 */
async function reportStartTrial(): Promise<void> {
  try {
    const res = await fetch('/api/tracking/trial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildTrackingContext()),
      cache: 'no-store',
      keepalive: true,
    });
    if (res.status !== 200) return;
    const data: { tracked?: boolean; eventId?: string } = await res.json();
    if (!data.tracked || !data.eventId) return;
    // asked again: Reject or a navigation may have come while the server answered
    if (!hasBrowserConsent() || !isReportableAddress()) return;
    const { fbq } = window as Window & { fbq?: (...args: unknown[]) => void };
    // no value or currency: a free trial is not revenue
    fbq?.('track', 'StartTrial', {}, { eventID: data.eventId });
  } catch {
    // tracking only
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// UPGRADE SUCCESS CONTENT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function UpgradeSuccessContent(): React.ReactElement {
  const { t } = useLocale();
  const { data: session, status, update } = useSession();
  const router = useRouter();
  const sessionUpdatedRef = useRef(false);

  const [subscription, setSubscription] = useState<SubscriptionState | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { isMarketingAllowed } = useConsent();
  const trialReportedRef = useRef(false);
  const tier = subscription?.tier;

  // `isMarketingAllowed` is here so that an Accept given on this page counts too
  useEffect(() => {
    if (tier !== 'PRO' || trialReportedRef.current || !hasBrowserConsent()) {
      return;
    }
    trialReportedRef.current = true;
    void reportStartTrial();
  }, [tier, isMarketingAllowed]);

  const fetchSubscription = useCallback(async (): Promise<void> => {
    try {
      setError(null);
      const res = await fetch('/api/subscription');

      if (!res.ok) {
        throw new Error('Failed to load subscription status');
      }

      const data = await res.json();
      setSubscription({
        tier: data.tier,
        provider: data.subscription?.provider ?? null,
        planType: data.subscription?.planType ?? null,
      });

      // When the database confirms PRO, refresh the client session token so
      // subsequent navigations (e.g. /dashboard, /terminal) immediately see PRO
      // without requiring a manual logout/login cycle.
      if (
        data.tier === 'PRO' &&
        !sessionUpdatedRef.current &&
        typeof update === 'function'
      ) {
        sessionUpdatedRef.current = true;
        try {
          await update();
        } catch (updateErr) {
          console.error('Failed to refresh session:', updateErr);
        }
      }
    } catch (err) {
      console.error('Failed to fetch subscription status:', err);
      setError(
        t(
          'upgrade.error_load_subscription',
          'Failed to load your subscription status.'
        )
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t, update]);

  useEffect(() => {
    if (status === 'authenticated') {
      fetchSubscription();
    }
  }, [status, fetchSubscription]);

  const handleRefresh = (): void => {
    setRefreshing(true);
    fetchSubscription();
  };

  if (status === 'loading' || (status === 'authenticated' && loading)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <Loader2 className="mx-auto mb-4 h-8 w-8 animate-spin text-muted-foreground" />
          <p className="text-muted-foreground">
            {t('upgrade.confirming', 'Confirming your upgrade...')}
          </p>
        </div>
      </div>
    );
  }

  if (!session) {
    router.push('/login?callbackUrl=/upgrade/success');
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">
          {t('upgrade.redirecting_login', 'Redirecting to login...')}
        </p>
      </div>
    );
  }

  const isPro = subscription?.tier === 'PRO';

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-8">
      <Card className="w-full max-w-lg shadow-lg">
        <CardHeader className="text-center">
          {isPro ? (
            <>
              <PartyPopper
                className="mx-auto mb-2 h-12 w-12 text-primary"
                aria-hidden="true"
              />
              <CardTitle
                className="text-2xl text-foreground"
                role="status"
                aria-live="polite"
              >
                {t('upgrade.welcome_pro', 'Welcome to PRO!')}
              </CardTitle>
              <Badge className="mx-auto mt-2 w-fit bg-primary/10 text-primary">
                {subscription?.provider === 'DLOCAL'
                  ? t('upgrade.activated', 'Activated')
                  : t('upgrade.subscription_active', 'Subscription Active')}
              </Badge>
            </>
          ) : (
            <>
              <Loader2
                className="mx-auto mb-2 h-12 w-12 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
              <CardTitle
                className="text-2xl text-foreground"
                role="status"
                aria-live="polite"
              >
                {t('upgrade.finishing', 'Finishing up your upgrade')}
              </CardTitle>
            </>
          )}
        </CardHeader>

        <CardContent className="space-y-6">
          {isPro ? (
            <>
              <p className="text-center text-muted-foreground">
                {t(
                  'upgrade.pro_active_desc',
                  "Your PRO subscription is active. Here's what you just unlocked:"
                )}
              </p>

              <ul className="space-y-3">
                {UNLOCKED_FEATURES.map((feature) => {
                  const Icon = feature.icon;
                  return (
                    <li
                      key={feature.nameKey}
                      className="flex items-start gap-3"
                    >
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/30">
                        <Check
                          className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                      </span>
                      <div>
                        <p className="font-medium text-foreground">
                          {t(feature.nameKey, feature.defaultName)}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {t(feature.detailKey, feature.defaultDetail)}
                        </p>
                      </div>
                      <Icon
                        className="ml-auto h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </li>
                  );
                })}
              </ul>

              <Button asChild className="w-full" size="lg">
                <Link href="/terminal">
                  {t('auth.login.go_to_workbench', 'Go to Workbench')}
                </Link>
              </Button>
            </>
          ) : (
            <>
              <p className="text-center text-muted-foreground" role="alert">
                {error ||
                  t(
                    'upgrade.waiting_provider',
                    "Your payment went through, but we're still waiting for confirmation from your payment provider. This is usually instant but can take a minute."
                  )}
              </p>

              <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
                <Button
                  variant="outline"
                  onClick={handleRefresh}
                  disabled={refreshing}
                >
                  <RefreshCw
                    className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                  />
                  {t('upgrade.check_again', 'Check Again')}
                </Button>
                <Button asChild>
                  <Link href="/terminal">
                    {t('auth.login.go_to_workbench', 'Go to Workbench')}
                  </Link>
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// MAIN EXPORT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default function UpgradeSuccessPage(): React.ReactElement {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <div className="text-center">
            <Loader2 className="mx-auto mb-4 h-8 w-8 animate-spin text-muted-foreground" />
            <p className="text-muted-foreground">
              <Translated k="upgrade.loading" fallback="Loading..." />
            </p>
          </div>
        </div>
      }
    >
      <UpgradeSuccessContent />
    </Suspense>
  );
}
