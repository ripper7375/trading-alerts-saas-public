'use client';

import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import {
  CODE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  SETTLEMENT_STATUS_LABELS,
  labelOf,
} from './labels';
import {
  formatUsd,
  portalPost,
  totalUsd,
  type DashboardData,
  type PortalCode,
} from './types';

type Filter = 'ALL' | 'PENDING_PAYMENT' | 'ACTIVE' | 'REDEEMED';
const FILTERS: Filter[] = ['ALL', 'PENDING_PAYMENT', 'ACTIVE', 'REDEEMED'];

/** An https URL on stripe.com, the only place the pay button may send the browser. */
function isStripeUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('stripe.com');
  } catch {
    return false;
  }
}

export function CodesTab({
  data,
  onChanged,
}: {
  data: DashboardData;
  onChanged: () => void;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const unitPrice = data.contract?.codePriceUsd ?? '0';
  const rows = useMemo(
    () => data.codes.filter((c) => filter === 'ALL' || c.status === filter),
    [data.codes, filter]
  );
  // Only unpaid codes that are not already on a checkout can be selected.
  const payable = useMemo(
    () =>
      data.codes.filter(
        (c) => c.status === 'PENDING_PAYMENT' && c.settlementId === null
      ),
    [data.codes]
  );

  const toggle = (id: string): void =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const copy = async (row: PortalCode): Promise<void> => {
    if (!row.code) return;
    try {
      await navigator.clipboard.writeText(row.code);
      setCopiedId(row.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Blocked clipboard: the code stays visible to copy by hand.
    }
  };

  const pay = async (): Promise<void> => {
    setPaying(true);
    setError(null);
    const reply = await portalPost<{ checkoutUrl?: string }>(
      '/api/reseller/settlements/stripe-checkout',
      { codeIds: [...selected] }
    );
    if (reply.ok && isStripeUrl(reply.data.checkoutUrl)) {
      window.location.assign(reply.data.checkoutUrl);
      return;
    }
    setPaying(false);
    const code = reply.data.code;
    setError(
      code === 'CODES_NOT_AVAILABLE'
        ? t(
            'reseller.pay.error.codes',
            'Some of these codes can no longer be paid for. Refresh and choose again.'
          )
        : code === 'CONTRACT_NOT_ACTIVE'
          ? t(
              'reseller.pay.error.contract',
              'Your contract is not active, so payment is not possible.'
            )
          : reply.status === 429
            ? t(
                'reseller.pay.error.rate',
                'Too many attempts. Please wait a while and try again.'
              )
            : t(
                'reseller.pay.error.generic',
                'The payment page could not be opened. Please try again.'
              )
    );
    onChanged();
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-border bg-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-foreground">
            {t('reseller.codes.title', 'Your codes')}
          </h2>
          <div className="flex flex-wrap gap-2" role="group">
            {FILTERS.map((f) => (
              <Button
                key={f}
                type="button"
                size="sm"
                variant={filter === f ? 'default' : 'outline'}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {f === 'ALL'
                  ? t('reseller.codes.filter_all', 'All')
                  : labelOf(t, CODE_STATUS_LABELS, f)}
              </Button>
            ))}
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="text-muted-foreground">
            {t('reseller.codes.empty', 'No codes in this view.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table
              className="w-full text-start text-sm"
              data-testid="reseller-codes"
            >
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="p-2 text-start" />
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_label', 'No.')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_code', 'Code')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_status', 'Status')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_redeemed', 'Redeemed on')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const canSelect =
                    row.status === 'PENDING_PAYMENT' &&
                    row.settlementId === null;
                  return (
                    <tr
                      key={row.id}
                      className="border-b border-border last:border-0"
                    >
                      <td className="p-2">
                        {canSelect ? (
                          <input
                            type="checkbox"
                            checked={selected.has(row.id)}
                            onChange={() => toggle(row.id)}
                            aria-label={row.sequenceLabel}
                          />
                        ) : null}
                      </td>
                      <td className="p-2">{row.sequenceLabel}</td>
                      <td className="p-2">
                        {row.code ? (
                          <span className="flex items-center gap-2">
                            <code>{row.code}</code>
                            {row.status === 'ACTIVE' ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => copy(row)}
                              >
                                {copiedId === row.id
                                  ? t('reseller.copied', 'Copied')
                                  : t('reseller.copy', 'Copy')}
                              </Button>
                            ) : null}
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="p-2">
                        {labelOf(t, CODE_STATUS_LABELS, row.status)}
                        {row.settlementId && row.status === 'PENDING_PAYMENT'
                          ? ` (${t('reseller.codes.in_checkout', 'in checkout')})`
                          : ''}
                      </td>
                      <td className="p-2">
                        {row.redeemedAt ? formatDate(row.redeemedAt) : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {payable.length > 0 && data.canPayByCard ? (
          <div
            className="mt-4 space-y-3 rounded-md bg-muted p-4"
            data-testid="reseller-pay-box"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="font-medium text-foreground">
                  {t('reseller.codes.selected', '{count} selected').replace(
                    '{count}',
                    String(selected.size)
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t('reseller.codes.total', 'Total: {total}').replace(
                    '{total}',
                    formatUsd(totalUsd(unitPrice, selected.size))
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setSelected(new Set(payable.map((c) => c.id)))}
                >
                  {t('reseller.codes.select_all', 'Select all unpaid codes')}
                </Button>
                <Button
                  type="button"
                  disabled={selected.size === 0 || paying}
                  onClick={pay}
                >
                  {paying
                    ? t('reseller.codes.paying', 'Opening the payment page...')
                    : t(
                        'reseller.codes.pay_button',
                        'Pay now with card (Stripe)'
                      )}
                </Button>
              </div>
            </div>
            <p className="text-sm text-muted-foreground">
              {t(
                'reseller.codes.pay_note',
                'Card payments only. Your codes unlock after Stripe confirms the payment.'
              )}
            </p>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          {t('reseller.settlements.title', 'Payments')}
        </h2>
        {data.settlements.length === 0 ? (
          <p className="text-muted-foreground">
            {t('reseller.settlements.empty', 'No payments yet.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table
              className="w-full text-sm"
              data-testid="reseller-settlements"
            >
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="p-2 text-start">
                    {t('reseller.settlements.col_reference', 'Reference')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.settlements.col_method', 'Method')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.settlements.col_codes', 'Codes')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.settlements.col_total', 'Total')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.settlements.col_status', 'Status')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.settlements.map((s) => (
                  <tr
                    key={s.id}
                    className="border-b border-border last:border-0"
                  >
                    <td className="p-2">{s.reference}</td>
                    <td className="p-2">
                      {labelOf(t, PAYMENT_METHOD_LABELS, s.paymentMethod)}
                    </td>
                    <td className="p-2">{s.codeCount}</td>
                    <td className="p-2">{formatUsd(s.totalUsd)}</td>
                    <td className="p-2">
                      {labelOf(t, SETTLEMENT_STATUS_LABELS, s.status)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
