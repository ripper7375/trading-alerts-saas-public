'use client';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useSession } from 'next-auth/react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CreditCard } from 'lucide-react';
import { useLocale } from '@/lib/context/locale-context';
import { wantsRenewal } from '@/lib/billing/renew';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export function CheckoutFallback(): React.ReactElement {
  const { t } = useLocale();
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <div className="mb-4 inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-current border-r-transparent" />
        <p className="text-muted-foreground">
          {t('checkout.loading_checkout', 'Loading checkout...')}
        </p>
      </div>
    </div>
  );
}

/**
 * Set by CheckoutAccess for a PRO user whose dLocal plan the server agreed they
 * may renew (Manage Subscription S4, W6). `expiresAt` is the current plan's end,
 * for the "days left are added" note.
 */
export interface CheckoutRenewal {
  renewing: boolean;
  expiresAt: string | null;
}

const RenewalContext = createContext<CheckoutRenewal>({
  renewing: false,
  expiresAt: null,
});

/** Whether this checkout is a verified early renewal of a dLocal plan. */
export function useCheckoutRenewal(): CheckoutRenewal {
  return useContext(RenewalContext);
}

/** What the server's subscription read says a PRO visitor may still do here. */
type ProAccess = 'checking' | 'renewal' | 'trial' | 'denied';

/**
 * A running no-card trial and no plan yet: the account is PRO, and may still
 * subscribe before the trial ends.
 */
function isInTrialOnly(data: {
  subscription?: unknown;
  trial?: { status?: string; endsAt?: string | null };
}): boolean {
  return (
    data?.subscription === null &&
    data.trial?.status === 'ACTIVE' &&
    Date.parse(data.trial.endsAt ?? '') > Date.now()
  );
}

/**
 * Shared existing sign-in and active-PRO boundaries for all checkout routes.
 *
 * Two exceptions to the active-PRO boundary, both read from
 * `GET /api/subscription` and decided again by the server when money is asked
 * for:
 *
 * - `?renew=1` (S4, W6) opens the checkout for a PRO user whose plan is a
 *   dLocal one, when the read offers `renew_now`. The marker alone proves
 *   nothing.
 * - a user whose PRO is only a running trial may subscribe before it ends.
 */
export function CheckoutAccess({
  children,
}: {
  children: ReactNode;
}): React.ReactElement {
  const { t } = useLocale();
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const callbackUrl = `${pathname}${query ? `?${query}` : ''}`;
  const renewalRequested = wantsRenewal(searchParams);
  const isPro = session?.user?.tier === 'PRO';
  const [proAccess, setProAccess] = useState<ProAccess>('checking');
  const [renewalExpiresAt, setRenewalExpiresAt] = useState<string | null>(null);
  useEffect(() => {
    if (status === 'unauthenticated')
      router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }, [status, router, callbackUrl]);
  useEffect(() => {
    if (!isPro) return;
    let cancelled = false;
    setProAccess('checking');
    fetch('/api/subscription')
      .then((response) => {
        if (!response.ok) throw new Error('subscription unavailable');
        return response.json();
      })
      .then((data) => {
        if (cancelled) return;
        const renewal =
          renewalRequested &&
          Array.isArray(data?.allowedActions) &&
          data.allowedActions.includes('renew_now') &&
          data?.subscription?.provider === 'DLOCAL';
        setRenewalExpiresAt(
          renewal ? (data.subscription.expiresAt ?? null) : null
        );
        setProAccess(
          renewal ? 'renewal' : isInTrialOnly(data) ? 'trial' : 'denied'
        );
      })
      .catch(() => {
        if (!cancelled) setProAccess('denied');
      });
    return () => {
      cancelled = true;
    };
  }, [renewalRequested, isPro]);
  if (status === 'loading') return <CheckoutFallback />;
  if (!session)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">
          {t('checkout.redirecting_login', 'Redirecting to login...')}
        </p>
      </div>
    );
  // Already PRO tier notification
  if (session.user.tier === 'PRO') {
    if (proAccess === 'checking') {
      return <CheckoutFallback />;
    }
    if (proAccess === 'trial') return <>{children}</>;
    if (proAccess === 'renewal') {
      return (
        <RenewalContext.Provider
          value={{ renewing: true, expiresAt: renewalExpiresAt }}
        >
          {children}
        </RenewalContext.Provider>
      );
    }
    return (
      <div className="min-h-screen bg-muted/30 py-8">
        <div className="container mx-auto max-w-2xl px-4">
          <Link
            href="/dashboard"
            className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('checkout.back_to_dashboard', 'Back to Dashboard')}
          </Link>

          <Card className="p-8 text-center shadow-lg">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CreditCard className="h-7 w-7" />
            </div>
            <h1 className="text-2xl font-bold text-foreground">
              {t('checkout.already_pro_title', "You're Already a PRO Member")}
            </h1>
            <p className="mx-auto mt-2 max-w-md text-muted-foreground">
              {t(
                'checkout.already_pro_desc',
                'Your account currently has active access to all PRO features, trading strategies, and real-time alerts.'
              )}
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Button asChild variant="outline">
                <Link href="/settings/billing">
                  {t('checkout.manage_subscription', 'Manage Subscription')}
                </Link>
              </Button>
              <Button asChild>
                <Link href="/terminal">
                  {t('auth.login.go_to_workbench', 'Go to Workbench')}
                </Link>
              </Button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
