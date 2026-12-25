'use client';

import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import { ictDateOf } from '@/lib/reseller/cutoff';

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
import { UsdtCard, type UsdtSubmitted } from './usdt-card';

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
  const { t, formatDate, formatDateTime } = useLocale();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [soldAtInput, setSoldAtInput] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const [usdtSent, setUsdtSent] = useState<UsdtSubmitted | null>(null);

  // the batch is a Bangkok calendar day: noon UTC of it shows as that day in any zone
  const batchTime = (iso: string): string =>
    t('reseller.settlements.batch_time', '{date}, 10:00 ICT').replace(
      '{date}',
      formatDate(`${ictDateOf(new Date(iso))}T12:00:00Z`)
    );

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
  // Unpaid codes whose sale was not reported yet: "Mark Sold / Report Sale" starts the SLA clock.
  const reportable = useMemo(
    () =>
      data.codes.filter(
        (c) => c.status === 'PENDING_PAYMENT' && !c.soldReportedAt
      ),
    [data.codes]
  );
  const slaHours = data.contract?.remittanceSlaHours ?? 48;
  const payIds = useMemo(() => {
    const ok = new Set(payable.map((c) => c.id));
    return [...selected].filter((id) => ok.has(id));
  }, [payable, selected]);
  const reportIds = useMemo(() => {
    const ok = new Set(reportable.map((c) => c.id));
    return [...selected].filter((id) => ok.has(id));
  }, [reportable, selected]);

  const toggle = (id: string): void =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // a bank or USDT transfer waits for a person, not for a card page
  const checking = t('reseller.payment_status.CHECKING', 'Being checked');
  const boundLabel = (settlementId: string): string => {
    const method = data.settlements.find(
      (s) => s.id === settlementId
    )?.paymentMethod;
    return method && method !== 'STRIPE_CHECKOUT'
      ? checking
      : t('reseller.codes.in_checkout', 'in checkout');
  };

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
      { codeIds: payIds }
    );
    if (reply.ok && isStripeUrl(reply.data.checkoutUrl)) {
      window.location.assign(reply.data.checkoutUrl);
      return;
    }
    setPaying(false);
    const code = reply.data.code;
    setError(
      code === 'STRIPE_CHECKOUT_DISABLED'
        ? t(
            'reseller.pay.error.card_off',
            'Card payment is not available right now.'
          )
        : code === 'CODES_NOT_AVAILABLE'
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

  const reportSold = async (): Promise<void> => {
    setReporting(true);
    setReportError(null);
    setReportMessage(null);
    const soldAt = soldAtInput ? new Date(soldAtInput) : null;
    if (soldAt && Number.isNaN(soldAt.getTime())) {
      setReporting(false);
      setReportError(
        t(
          'reseller.codes.report_error.date',
          'The collection date must not be in the future, more than 90 days ago, or before your contract started.'
        )
      );
      return;
    }
    const reply = await portalPost<{ reported?: number }>(
      '/api/reseller/codes/report-sold',
      soldAt
        ? { codeIds: reportIds, soldAt: soldAt.toISOString() }
        : { codeIds: reportIds }
    );
    setReporting(false);
    if (reply.ok) {
      setReportMessage(
        t(
          'reseller.codes.report_success',
          '{count} code(s) reported as sold. Your payment window has started.'
        ).replace('{count}', String(reply.data.reported ?? reportIds.length))
      );
      setSelected(new Set());
      setSoldAtInput('');
    } else {
      const code = reply.data.code;
      setReportError(
        code === 'ALREADY_REPORTED' ||
          code === 'INVALID_STATE' ||
          code === 'NOT_FOUND'
          ? t(
              'reseller.codes.report_error.state',
              'Some of these codes were already reported or are no longer unpaid. Refresh and choose again.'
            )
          : code === 'INVALID_SOLD_AT'
            ? t(
                'reseller.codes.report_error.date',
                'The collection date must not be in the future, more than 90 days ago, or before your contract started.'
              )
            : reply.status === 429
              ? t(
                  'reseller.codes.report_error.rate',
                  'Too many attempts. Please wait a while and try again.'
                )
              : t(
                  'reseller.codes.report_error.generic',
                  'The sale could not be reported. Please try again.'
                )
      );
    }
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
                    {t('reseller.codes.col_sold', 'Sale reported')}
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
                    (row.settlementId === null || !row.soldReportedAt);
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
                            {row.status === 'ACTIVE' ||
                            (row.status === 'PENDING_PAYMENT' &&
                              data.claimsEnabled) ? (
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
                          ? ` (${boundLabel(row.settlementId)})`
                          : ''}
                        {row.customerWaitingSince ? (
                          <span
                            className="block text-xs font-medium text-primary"
                            data-testid="reseller-code-waiting"
                          >
                            {t(
                              'reseller.codes.waiting_since',
                              'Customer waiting since {time}'
                            ).replace(
                              '{time}',
                              formatDateTime(row.customerWaitingSince)
                            )}
                          </span>
                        ) : null}
                      </td>
                      <td className="p-2" data-testid="reseller-code-sold">
                        {row.soldReportedAt ? (
                          <span className="inline-flex flex-col gap-0.5">
                            <span className="inline-flex w-fit rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                              {t('reseller.codes.sold_badge', 'Sold')}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {formatDateTime(row.soldReportedAt)}
                            </span>
                            {row.status === 'PENDING_PAYMENT' ? (
                              <span className="text-xs text-muted-foreground">
                                {t(
                                  'reseller.codes.pay_by',
                                  'Pay by {date}'
                                ).replace(
                                  '{date}',
                                  formatDateTime(
                                    new Date(
                                      new Date(row.soldReportedAt).getTime() +
                                        slaHours * 3_600_000
                                    )
                                  )
                                )}
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          '-'
                        )}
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
                    String(payIds.length)
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  {t('reseller.codes.total', 'Total: {total}').replace(
                    '{total}',
                    formatUsd(totalUsd(unitPrice, payIds.length))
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
                {data.stripeCheckoutEnabled ? (
                  <Button
                    type="button"
                    disabled={payIds.length === 0 || paying}
                    onClick={pay}
                  >
                    {paying
                      ? t(
                          'reseller.codes.paying',
                          'Opening the payment page...'
                        )
                      : t(
                          'reseller.codes.pay_button',
                          'Pay now with card (Stripe)'
                        )}
                  </Button>
                ) : null}
              </div>
            </div>
            {data.stripeCheckoutEnabled ? (
              <p className="text-sm text-muted-foreground">
                {t(
                  'reseller.codes.pay_note',
                  'Card payments only. Your codes unlock after Stripe confirms the payment.'
                )}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        ) : null}

        {payable.length > 0 && data.canPayByCard ? (
          <UsdtCard
            codeIds={payIds}
            totalUsdt={totalUsd(unitPrice, payIds.length)}
            registeredWallet={data.reseller.registeredTronWallet ?? null}
            onSubmitted={(result) => {
              setUsdtSent(result);
              setSelected(new Set());
            }}
            onChanged={onChanged}
          />
        ) : null}

        {usdtSent ? (
          <div role="status" className="mt-4 space-y-1 text-sm">
            <p className="text-foreground">
              {t(
                'reseller.usdt.success',
                'Transfer submitted for checking. Activation batch: {batch}.'
              ).replace(
                '{batch}',
                usdtSent.cutoffBatchDate
                  ? batchTime(usdtSent.cutoffBatchDate)
                  : '-'
              )}
            </p>
            {usdtSent.walletMismatch ? (
              <p className="text-destructive">
                {t(
                  'reseller.usdt.warning_wallet',
                  'The sending wallet differs from your registered wallet. We will check it before activating your codes.'
                )}
              </p>
            ) : null}
          </div>
        ) : null}

        {reportable.length > 0 ? (
          <div
            className="mt-4 space-y-3 rounded-md bg-muted p-4"
            data-testid="reseller-report-sold-box"
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="reseller-sold-at"
                  className="block text-sm font-medium text-foreground"
                >
                  {t(
                    'reseller.codes.report_date',
                    'Date and time you collected the money (optional, defaults to now)'
                  )}
                </label>
                <input
                  id="reseller-sold-at"
                  type="datetime-local"
                  value={soldAtInput}
                  onChange={(e) => setSoldAtInput(e.target.value)}
                  className="rounded-md border border-border bg-background px-2 py-1 text-sm"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={reportIds.length === 0 || reporting}
                onClick={reportSold}
              >
                {reporting
                  ? t('reseller.codes.reporting', 'Reporting...')
                  : t(
                      'reseller.codes.report_button',
                      'Mark Sold / Report Sale'
                    )}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {t(
                'reseller.codes.report_note',
                'Reporting a sale starts your {hours}-hour window to pay for these codes.'
              ).replace('{hours}', String(slaHours))}
            </p>
            {reportMessage ? (
              <p role="status" className="text-sm text-foreground">
                {reportMessage}
              </p>
            ) : null}
            {reportError ? (
              <p role="alert" className="text-sm text-destructive">
                {reportError}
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
                  <th className="p-2 text-start">
                    {t('reseller.settlements.col_batch', 'Activation batch')}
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
                      {s.status === 'PENDING_VERIFICATION' &&
                      s.paymentMethod !== 'STRIPE_CHECKOUT'
                        ? checking
                        : labelOf(t, SETTLEMENT_STATUS_LABELS, s.status)}
                    </td>
                    <td className="p-2">
                      {s.status === 'PENDING_VERIFICATION' && s.cutoffBatchDate
                        ? batchTime(s.cutoffBatchDate)
                        : '-'}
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
