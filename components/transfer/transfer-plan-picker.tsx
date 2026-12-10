'use client';

/**
 * `/checkout/transfer`: choose a plan, create the order (WP-B2). Only the two
 * public plans are offered, at the live SystemConfig prices; the baht amount is
 * decided on the server when the order is created.
 *
 * @module components/transfer/transfer-plan-picker
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';
import { TaxExcludedNote } from '@/components/pricing/tax-excluded-note';

type Plan = 'FOUR_MONTH' | 'YEARLY';

export function TransferPlanPicker(): React.ReactElement {
  const { t, formatCurrency } = useLocale();
  const { fourMonthPrice = 0, annualPrice = 0 } = useAffiliateConfig();
  const router = useRouter();
  const [plan, setPlan] = useState<Plan>('FOUR_MONTH');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plans: Array<{ value: Plan; label: string; price: number }> = [
    {
      value: 'FOUR_MONTH',
      label: t('checkout.four_month', '4-Month'),
      price: fourMonthPrice,
    },
    {
      value: 'YEARLY',
      label: t('checkout.annual', 'Annual'),
      price: annualPrice,
    },
  ];

  const start = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/payments/transfer/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ planType: plan }),
      });
      const body = (await response.json().catch(() => null)) as {
        reference?: unknown;
      } | null;
      if (response.ok && typeof body?.reference === 'string') {
        router.push(`/checkout/transfer/${body.reference}`);
        return;
      }
      setError(
        response.status === 503
          ? t(
              'transfer.error_no_rate',
              'We cannot quote a price right now. Please try again later.'
            )
          : t(
              'transfer.error_generic',
              'Something went wrong. Please try again.'
            )
      );
    } catch {
      setError(
        t('transfer.error_generic', 'Something went wrong. Please try again.')
      );
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto max-w-xl space-y-6 p-4">
      <h1 className="text-2xl font-bold text-foreground">
        {t('transfer.title', 'Pay by bank transfer')}
      </h1>
      <p className="text-sm text-muted-foreground">
        {t('transfer.choose_plan', 'Choose your plan')}
      </p>
      <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
        {plans.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={plan === option.value}
            onClick={() => setPlan(option.value)}
            className={`rounded-lg border-2 p-4 text-left ${
              plan === option.value ? 'border-primary' : 'border-border'
            }`}
          >
            <span className="block font-semibold text-foreground">
              {option.label}
            </span>
            <span className="text-sm text-muted-foreground">
              {formatCurrency(option.price)}
            </span>
          </button>
        ))}
      </div>
      <TaxExcludedNote />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="w-full" disabled={busy} onClick={() => void start()}>
        {t('transfer.start_order', 'Continue to payment details')}
      </Button>
    </div>
  );
}
