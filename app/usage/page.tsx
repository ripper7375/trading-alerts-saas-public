import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Bell, BrainCircuit, Gauge, Sparkles } from 'lucide-react';

import { getPlanTerms } from '@/lib/billing/plan-terms';
import AppHeader from '@/components/layout/app-header';
import { StatsCard } from '@/components/dashboard/stats-card';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  ProPlanCountdown,
  type ProPlanCountdownLabels,
} from '@/components/usage/pro-plan-countdown';
import {
  TopUpHistory,
  type TopUpHistoryLabels,
} from '@/components/usage/top-up-history';
import { getSession } from '@/lib/auth/session';
import {
  isProCountdownEnabled,
  isProCountdownPushEnabled,
  readProCountdownSnapshot,
} from '@/lib/billing/pro-countdown/read';
import { readTopUps } from '@/lib/billing/pro-countdown/top-ups';
import { isActiveSnapshot } from '@/lib/billing/pro-countdown/types';
import { prisma } from '@/lib/db/prisma';
import { getDictionary } from '@/lib/i18n/get-dictionary';
import { getServerLanguage } from '@/lib/i18n/server-locale';
import { getAiTokenUsage } from '@/lib/rate-limit';
import { getTierConfig, type Tier } from '@/lib/tier-config';

/**
 * Usage Meter page (`/usage`) — replaces the former `/dashboard` overview.
 *
 * Server component. A PRO user sees two meters, both read from real data:
 * - Active Alerts: the alerts counted in the database against the tier's limit
 * - Monthly LLM Token Quota: this month's AI token counter in Redis
 *   (`ratelimit:ai_tokens:{userId}:{yyyy-mm}`) against the tier's quota
 *
 * - Remaining Time on PRO Plan: a live countdown, only for a user whose plan is
 *   a Reseller-code top-up (`lib/billing/pro-countdown`); every other PRO user
 *   sees no such block. Display-only, off with `PRO_COUNTDOWN_ENABLED=false`.
 *   The countdown also listens for the server's "re-read now" push (off with
 *   `PRO_COUNTDOWN_PUSH_ENABLED=false`; polling stays on either way).
 * - Top-up history: under that countdown, one row per Reseller code the user
 *   redeemed (when, how many days, the last four characters of the code).
 *
 * A FREE user sees a notice with an upgrade button instead: the meters belong
 * to the PRO plan.
 */
export default async function UsagePage(): Promise<React.ReactElement> {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  const userId = session.user.id;
  const userTier = (session.user.tier || 'FREE') as Tier;

  const language = await getServerLanguage();
  const dict = getDictionary(language);
  const title = dict['nav.usage_meter'] || 'Usage Meter';

  const header = <AppHeader title={title} tier={userTier} />;

  if (userTier !== 'PRO') {
    return (
      <div className="flex h-screen w-full flex-col overflow-y-auto bg-background">
        {header}

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 md:p-6">
          <Card className="border-l-4 border-l-amber-500 bg-amber-500/5">
            <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
              <Gauge className="h-10 w-10 text-amber-600 dark:text-amber-400" />
              <p
                data-testid="usage-free-notice"
                className="max-w-xl text-sm font-medium text-foreground"
              >
                {dict['usage.free_unavailable'] ||
                  'Usage Meter is not available for the FREE plan. Please upgrade to the PRO plan.'}
              </p>
              <Button
                asChild
                className="h-9 bg-gradient-to-r from-amber-500 to-amber-600 text-xs font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 hover:from-amber-400 hover:to-amber-500"
              >
                <Link href="/pricing">
                  <Sparkles className="mr-1.5 h-4 w-4 fill-black" />
                  {dict['usage.upgrade_to_pro_plan'] || 'Upgrade to PRO plan'}
                </Link>
              </Button>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const tierConfig = getTierConfig(userTier);
  const maxAlerts =
    userTier === 'PRO'
      ? (await getPlanTerms()).maxAlerts
      : tierConfig.maxAlerts;

  // The alert count, the token counter and the plan's remaining time are
  // independent: read them together. The remaining time is display-only, so a
  // failed read (or the kill switch) just leaves that block out.
  let alertCount = 0;
  const [alertResult, tokensUsed, countdown, topUps] = await Promise.all([
    prisma.alert.count({ where: { userId } }).catch((error: unknown) => {
      console.error('Error fetching usage data:', error);
      return null;
    }),
    getAiTokenUsage(userId),
    isProCountdownEnabled()
      ? readProCountdownSnapshot(userId).catch((error: unknown) => {
          console.error(
            'Error fetching PRO countdown:',
            error instanceof Error ? error.name : 'unknown error'
          );
          return null;
        })
      : Promise.resolve(null),
    isProCountdownEnabled()
      ? readTopUps(userId).catch((error: unknown) => {
          console.error(
            'Error fetching top-up history:',
            error instanceof Error ? error.name : 'unknown error'
          );
          return null;
        })
      : Promise.resolve(null),
  ]);
  if (alertResult !== null) alertCount = alertResult;

  const numbers = new Intl.NumberFormat(language);
  const tokenQuota = tierConfig.aiMonthlyTokenQuota;
  const tokenText =
    tokensUsed === null
      ? '—'
      : `${numbers.format(tokensUsed)} / ${numbers.format(tokenQuota)}`;

  const countdownLabels: ProPlanCountdownLabels = {
    title: dict['usage.pro_time.title'] || 'Remaining Time on PRO Plan',
    note:
      dict['usage.pro_time.note'] ||
      'When the countdown reaches zero, your PRO features stay on until our next automatic plan check. After that, your account returns to the FREE plan.',
    accessUntil:
      dict['usage.pro_time.access_until'] ||
      'PRO features stay available until about {time}, when the next automatic plan check runs.',
    ended: dict['usage.pro_time.ended'] || 'Your PRO time has run out.',
    switching:
      dict['usage.pro_time.switching'] ||
      'Your account is switching to the FREE plan.',
    added:
      dict['usage.pro_time.added'] || '{amount} added from a Reseller code',
    dateChanged:
      dict['usage.pro_time.date_changed'] || 'Your PRO end date was updated.',
    stale:
      dict['usage.pro_time.stale'] ||
      'Could not refresh. Showing the last known time.',
    ariaLabel:
      dict['usage.pro_time.aria_label'] ||
      'Remaining time on PRO plan: {duration}',
    endsOn: dict['billing.ends_on'] || 'PRO ends on:',
    expiringChip: dict['billing.status.expiring'] || 'Expires soon',
    redeemCta: dict['redeem.title'] || 'Activate your PRO pass',
  };

  const topUpLabels: TopUpHistoryLabels = {
    title: dict['usage.pro_time.history_title'] || 'Top-up history',
    amount: dict['usage.pro_time.history_amount'] || '{amount} added',
    code: dict['usage.pro_time.history_code'] || 'Code ending {last4}',
    empty: dict['usage.pro_time.history_empty'] || 'No top-ups to show yet.',
    note:
      dict['usage.pro_time.history_note'] ||
      'Each row is a code you redeemed. Its days were added to your PRO end date.',
  };

  return (
    <div className="flex h-screen w-full flex-col overflow-y-auto bg-background">
      {header}

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 md:p-6">
        {/* Alert Usage Card */}
        <StatsCard
          title={dict['dashboard.stat_active_alerts'] || 'Active Alerts'}
          value={`${alertCount}/${maxAlerts}`}
          icon={Bell}
          variant="usage"
          current={alertCount}
          max={Math.max(maxAlerts, 1)}
          approachingLimitLabel={
            dict['dashboard.approaching_limit'] || 'Approaching limit'
          }
        />

        {/* Monthly LLM Token Quota Card */}
        <StatsCard
          title={dict['usage.llm_quota_title'] || 'Monthly LLM Token Quota'}
          value={tokenText}
          description={dict['usage.tokens_used'] || 'Tokens used'}
          icon={BrainCircuit}
          variant="usage"
          current={tokensUsed ?? 0}
          max={Math.max(tokenQuota, 1)}
          usageText={tokenText}
          approachingLimitLabel={
            dict['dashboard.approaching_limit'] || 'Approaching limit'
          }
        />

        {/* Remaining time and top-up history of a Reseller-code plan (every other PRO user: none) */}
        {isActiveSnapshot(countdown) && (
          <>
            <ProPlanCountdown
              initialSnapshot={countdown}
              labels={countdownLabels}
              push={isProCountdownPushEnabled()}
            />
            {topUps !== null && (
              <TopUpHistory rows={topUps} labels={topUpLabels} />
            )}
          </>
        )}
      </main>
    </div>
  );
}
