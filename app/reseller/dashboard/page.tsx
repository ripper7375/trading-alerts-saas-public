import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { ResellerDashboard } from '@/components/reseller/dashboard/reseller-dashboard';
import { ResellerUnavailable } from '@/components/reseller/dashboard/reseller-unavailable';
import { resolveResellerPageAccess } from '@/lib/reseller/guard';

// A private partner page: never indexed, never cached, rendered per request.
export const metadata: Metadata = {
  title: 'DavinTrade',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/**
 * `/reseller/dashboard` -- the reseller's self-serve portal (Milestone 5).
 *
 * The server decides who gets in (`resolveResellerPageAccess()`, the same guard as
 * `/api/reseller/**`): a signed-out visitor goes to the login with a callback, a user who is not a
 * reseller goes to the normal dashboard, and a suspended reseller (or a paused program) sees a
 * plain notice. The data itself is read by the browser from `GET /api/reseller/dashboard`, which
 * checks the same guard again.
 */
export default async function ResellerDashboardPage(): Promise<React.ReactElement> {
  const access = await resolveResellerPageAccess();
  if (access.kind === 'login') {
    redirect('/login?callbackUrl=/reseller/dashboard');
  }
  if (access.kind === 'not-a-reseller') {
    redirect('/dashboard');
  }
  if (access.kind === 'unavailable') {
    return (
      <ResellerUnavailable
        reason={
          access.code === 'RESELLER_PROGRAM_DISABLED'
            ? 'disabled'
            : 'not-active'
        }
      />
    );
  }
  return (
    <Suspense fallback={null}>
      <ResellerDashboard />
    </Suspense>
  );
}
