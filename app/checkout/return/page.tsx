'use client';

/**
 * Checkout Return Landing Page
 *
 * dLocal redirects the customer back here after they complete (or abandon)
 * payment on dLocal's own hosted page. Fetches the real payment record from
 * GET /api/payments/dlocal/[paymentId] and renders its live status — no
 * status is inferred from the URL alone.
 *
 * @module app/checkout/return/page
 */

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Ban,
  RotateCcw,
  AlertTriangle,
  Loader2,
} from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency } from '@/lib/utils/formatters';
import { COUNTRY_NAMES } from '@/lib/dlocal/constants';
import { readRenewalPayment } from '@/lib/billing/renew';
import type { DLocalCountry, PaymentStatus } from '@/types/dlocal';
import { useLocale } from '@/lib/context/locale-context';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface PaymentDetails {
  id: string;
  paymentId: string;
  status: PaymentStatus;
  providerStatus: string;
  amount: {
    local: string;
    usd: string;
    currency: string;
  };
  country: string | null;
  paymentMethod: string | null;
  planType: string | null;
  duration: number | null;
  createdAt: string;
  updatedAt: string;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STATUS PRESENTATION
//
// Real vocabulary (types/dlocal.ts's PaymentStatus, matches the Payment
// model's own `status` field comment): PENDING | COMPLETED | FAILED |
// CANCELLED | REFUNDED. This is deliberately NOT the PAID/PENDING/
// REJECTED/CANCELLED list this order's own draft text used -- verified
// against the real type/schema before writing this, per the Data Contract
// (dial LOW) rule.
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const STATUS_PRESENTATION: Record<
  PaymentStatus,
  {
    labelKey: string;
    label: string;
    descKey: string;
    description: string;
    icon: typeof CheckCircle2;
    badgeClassName: string;
    iconClassName: string;
  }
> = {
  COMPLETED: {
    labelKey: 'checkout.status_completed',
    label: 'Payment Successful',
    descKey: 'checkout.status_completed_desc',
    description: 'Your PRO subscription is now active. Welcome aboard!',
    icon: CheckCircle2,
    badgeClassName:
      'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
    iconClassName: 'text-emerald-600 dark:text-emerald-400',
  },
  PENDING: {
    labelKey: 'checkout.status_pending',
    label: 'Payment Pending',
    descKey: 'checkout.status_pending_desc',
    description:
      "We're still waiting for confirmation from your payment method. This can take a few minutes for some local payment methods.",
    icon: Clock,
    badgeClassName:
      'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
    iconClassName: 'text-amber-600 dark:text-amber-400',
  },
  FAILED: {
    labelKey: 'checkout.status_failed',
    label: 'Payment Failed',
    descKey: 'checkout.status_failed_desc',
    description:
      'Your payment could not be completed. No charge was made. You can try again with the same or a different payment method.',
    icon: XCircle,
    badgeClassName: 'bg-destructive/10 text-destructive',
    iconClassName: 'text-destructive',
  },
  CANCELLED: {
    labelKey: 'checkout.status_cancelled',
    label: 'Payment Cancelled',
    descKey: 'checkout.status_cancelled_desc',
    description:
      'This payment was cancelled before it completed. No charge was made.',
    icon: Ban,
    badgeClassName: 'bg-muted text-muted-foreground',
    iconClassName: 'text-muted-foreground',
  },
  REFUNDED: {
    labelKey: 'checkout.status_refunded',
    label: 'Payment Refunded',
    descKey: 'checkout.status_refunded_desc',
    description: 'This payment has been refunded.',
    icon: RotateCcw,
    badgeClassName: 'bg-primary/10 text-primary',
    iconClassName: 'text-primary',
  },
};

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CHECKOUT RETURN CONTENT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function CheckoutReturnContent(): React.ReactElement {
  const { t, formatDateTime } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [payment, setPayment] = useState<PaymentDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // True when this tab started the renewal of a dLocal plan (S4, W6): the page
  // then offers a way back to /settings/billing.
  const [renewalReturn, setRenewalReturn] = useState(false);

  // dLocal's own callback convention uses `payment_id`; support the
  // camelCase form too since this codebase's own create-payment response
  // (app/api/payments/dlocal/create/route.ts) calls the same field
  // `paymentId`.
  const paymentId =
    searchParams.get('payment_id') || searchParams.get('paymentId');

  const fetchPayment = useCallback(async (): Promise<void> => {
    if (!paymentId) {
      setError(
        t(
          'checkout.error_no_payment_ref',
          'No payment reference was provided in the return URL.'
        )
      );
      setLoading(false);
      return;
    }

    try {
      setError(null);
      const res = await fetch(
        `/api/payments/dlocal/${encodeURIComponent(paymentId)}`
      );

      if (res.status === 401) {
        router.push(
          `/login?callbackUrl=${encodeURIComponent(
            `/checkout/return?payment_id=${paymentId}`
          )}`
        );
        return;
      }

      if (res.status === 404) {
        setError(
          t(
            'checkout.error_payment_not_found',
            'We could not find a payment matching this reference.'
          )
        );
        setLoading(false);
        return;
      }

      if (res.status === 403) {
        setError(
          t(
            'checkout.error_payment_forbidden',
            'This payment does not belong to your account.'
          )
        );
        setLoading(false);
        return;
      }

      if (!res.ok) {
        throw new Error(
          t(
            'checkout.error_load_payment_status',
            'Failed to load payment status'
          )
        );
      }

      const data: PaymentDetails = await res.json();
      setPayment(data);
    } catch (err) {
      console.error('Failed to fetch payment status:', err);
      setError(
        t(
          'checkout.error_load_payment_status_retry',
          'Failed to load your payment status. Please try again.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [paymentId, router, t]);

  useEffect(() => {
    fetchPayment();
  }, [fetchPayment]);

  useEffect(() => {
    setRenewalReturn(Boolean(paymentId) && readRenewalPayment() === paymentId);
  }, [paymentId]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <Loader2 className="mx-auto mb-4 h-8 w-8 animate-spin text-muted-foreground" />
          <p className="text-muted-foreground">
            {t(
              'checkout.checking_payment_status',
              'Checking your payment status...'
            )}
          </p>
        </div>
      </div>
    );
  }

  if (error || !payment) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <AlertTriangle
              className="mx-auto h-10 w-10 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <div role="alert" aria-live="assertive">
              <p className="font-medium text-foreground">
                {t(
                  'checkout.unable_show_status',
                  'Unable to show payment status'
                )}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{error}</p>
            </div>
            <div className="flex justify-center gap-3">
              <Button asChild variant="outline">
                <Link href="/checkout">
                  {t('checkout.back_to_checkout', 'Back to Checkout')}
                </Link>
              </Button>
              <Button asChild>
                <Link href="/terminal">
                  {t('auth.login.go_to_workbench', 'Go to Workbench')}
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const presentation = STATUS_PRESENTATION[payment.status];
  const StatusIcon = presentation.icon;
  const countryName = payment.country
    ? COUNTRY_NAMES[payment.country as DLocalCountry] || payment.country
    : null;

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-8">
      <Card className="w-full max-w-lg shadow-lg">
        <CardHeader className="text-center">
          <StatusIcon
            className={`mx-auto mb-2 h-12 w-12 ${presentation.iconClassName}`}
            aria-hidden="true"
          />
          <CardTitle
            className="text-2xl text-foreground"
            role="status"
            aria-live="polite"
          >
            {t(presentation.labelKey, presentation.label)}
          </CardTitle>
          <Badge
            className={`mx-auto mt-2 w-fit ${presentation.badgeClassName}`}
          >
            {payment.status}
          </Badge>
        </CardHeader>

        <CardContent className="space-y-6">
          <p className="text-center text-muted-foreground">
            {t(presentation.descKey, presentation.description)}
          </p>

          {/* Order summary */}
          <div className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t('checkout.plan', 'Plan')}
              </span>
              <span className="font-medium">
                {payment.planType === 'THREE_DAY'
                  ? t('checkout.three_day_trial', '3-Day Trial')
                  : payment.planType === 'MONTHLY'
                    ? t('checkout.monthly_pro', 'Monthly PRO')
                    : payment.planType === 'YEARLY'
                      ? t('checkout.annual_pro', 'Annual PRO')
                      : payment.planType || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t('checkout.amount', 'Amount')}
              </span>
              <span className="font-medium">
                {formatCurrency(
                  parseFloat(payment.amount.local),
                  payment.amount.currency
                )}{' '}
                <span className="text-muted-foreground">
                  (≈ {formatCurrency(parseFloat(payment.amount.usd), 'USD')})
                </span>
              </span>
            </div>
            {countryName && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  {t('checkout.country', 'Country')}
                </span>
                <span className="font-medium">{t(countryName)}</span>
              </div>
            )}
            {payment.paymentMethod && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  {t('checkout.payment_method', 'Payment method')}
                </span>
                <span className="font-medium">{payment.paymentMethod}</span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t('checkout.reference', 'Reference')}
              </span>
              <span className="font-mono text-xs">{payment.paymentId}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {t('checkout.date', 'Date')}
              </span>
              <span className="font-medium">
                {formatDateTime(payment.createdAt)}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
            {payment.status === 'FAILED' || payment.status === 'CANCELLED' ? (
              <Button asChild variant="outline">
                <Link href="/checkout">
                  {t('checkout.try_again', 'Try Again')}
                </Link>
              </Button>
            ) : null}
            {renewalReturn && (
              <Button asChild>
                <Link
                  href={
                    payment.status === 'COMPLETED'
                      ? '/settings/billing?done=renewed'
                      : '/settings/billing'
                  }
                >
                  {t('billing.cancel_flow.back_to_billing', 'Back to billing')}
                </Link>
              </Button>
            )}
            <Button asChild variant={renewalReturn ? 'outline' : 'default'}>
              <Link href="/terminal">
                {t('auth.login.go_to_workbench', 'Go to Workbench')}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// MAIN EXPORT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function CheckoutReturnFallback(): React.ReactElement {
  const { t } = useLocale();
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <Loader2 className="mx-auto mb-4 h-8 w-8 animate-spin text-muted-foreground" />
        <p className="text-muted-foreground">{t('Loading...', 'Loading...')}</p>
      </div>
    </div>
  );
}

export default function CheckoutReturnPage(): React.ReactElement {
  return (
    <Suspense fallback={<CheckoutReturnFallback />}>
      <CheckoutReturnContent />
    </Suspense>
  );
}
