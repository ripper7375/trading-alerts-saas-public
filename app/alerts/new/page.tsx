/**
 * Create Alert Page (Server Component) — V8
 *
 * Alerts are a PRO-exclusive feature: FREE users see the PRO-upgrade
 * landing. PRO users create alerts on XAUUSD (fixed) with M5/M15.
 *
 * @module app/(dashboard)/alerts/new/page
 */

import { redirect } from 'next/navigation';

import { getPlanTerms } from '@/lib/billing/plan-terms';
import AppHeader from '@/components/layout/app-header';
import { AlertsProUpgrade } from '@/components/alerts/alerts-pro-upgrade';
import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { SYMBOLS, TIMEFRAMES, type Tier } from '@/lib/tier-config';
import { getServerLanguage } from '@/lib/i18n/server-locale';
import { getDictionary } from '@/lib/i18n/get-dictionary';

import { CreateAlertClient } from './create-alert-client';

// Force dynamic rendering since this page uses headers via getSession
export const dynamic = 'force-dynamic';

/**
 * Create Alert Page
 */
export default async function CreateAlertPage(): Promise<React.JSX.Element> {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  const tier = (session.user?.tier as Tier) || 'FREE';

  // V8: Alerts are PRO-exclusive — show upgrade landing to FREE users
  const isPro = tier === 'PRO';
  const { maxAlerts: limit } = await getPlanTerms();

  // Count existing active alerts (PRO only -- FREE never reaches CreateAlertClient)
  const [activeAlertCount, language] = await Promise.all([
    isPro
      ? prisma.alert.count({
          where: {
            userId: session.user.id,
            isActive: true,
          },
        })
      : 0,
    getServerLanguage(),
  ]);

  const canCreate = activeAlertCount < limit;
  const dict = getDictionary(language);

  return (
    <div className="flex h-screen w-full flex-col overflow-y-auto bg-background">
      <AppHeader
        title={dict['New Alert Rule Wizard'] || 'New Alert Rule Wizard'}
        subtitle={
          dict['alerts.new_wizard_subtitle'] ||
          'Define Technical Channel & Line Breach Triggers'
        }
        tier={tier}
      />
      <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">
        {isPro ? (
          <CreateAlertClient
            userTier={tier}
            limit={limit}
            currentCount={activeAlertCount}
            canCreate={canCreate}
            availableSymbols={[...SYMBOLS]}
            availableTimeframes={[...TIMEFRAMES]}
          />
        ) : (
          <AlertsProUpgrade />
        )}
      </main>
    </div>
  );
}
