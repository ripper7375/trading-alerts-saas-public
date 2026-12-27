'use client';

/**
 * `/admin/resellers/bonus-payouts` (View Bonus v2 M4): the monthly Wise batch of approved View
 * Bonuses. The 5th's cron drafts it; here an admin prepares the transfers at Wise, completes the
 * batch, funds it at the bank by the 10th and records that. Every step needs a fresh authenticator
 * code. A claim is marked PAID only when Wise reports the money sent.
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocale } from '@/lib/context/locale-context';

import {
  adminApi,
  fmtDateTime,
  usd,
  utcInputToIso,
  withStepUp,
} from '../_lib/api';
import {
  ActionDialog,
  ErrorLine,
  Field,
  StatusBadge,
  WhtNotice,
} from '../_lib/ui';

interface BatchSummary {
  id: string;
  batchNumber: string;
  periodKey: string;
  status: string;
  totalUsd: string;
  itemCount: number;
  createdAt: string;
}

interface BatchItem {
  id: string;
  partnerHandle: string | null;
  amountUsd: string;
  claimCount: number;
  status: string;
  failureReason: string | null;
  payoutReference: string | null;
  transfer: {
    wiseTransferId: string | null;
    currentState: string;
    targetCurrency: string;
    targetValue: string;
    hasActiveIssues: boolean;
  } | null;
}

interface BatchDetail extends BatchSummary {
  payInDetails: unknown;
  items: BatchItem[];
}

interface PreviewRow {
  resellerId: string;
  partnerHandle: string | null;
  amountUsd: string;
  claimCount: number;
  reason?: string;
  finalSweep?: boolean;
}

interface Preview {
  periodKey: string;
  payouts: PreviewRow[];
  held: PreviewRow[];
}

type Step = 'prepare' | 'complete' | 'mark-funded' | 'cancel';

const BASE = '/api/admin/resellers/payout-batches';

const HELD_REASONS: Record<string, readonly [string, string]> = {
  HELD_NOT_ACTIVE: [
    'admin.resellerPayouts.held_not_active',
    'Reseller account is not active',
  ],
  HELD_TAX_DOC: [
    'admin.resellerPayouts.held_tax_doc',
    'Tax document not verified',
  ],
  HELD_NO_RECIPIENT: [
    'admin.resellerPayouts.held_no_recipient',
    'No usable Wise bank account',
  ],
  HELD_BANK_CHANGE_72H: [
    'admin.resellerPayouts.held_bank_change',
    'Bank details changed in the last 72 hours',
  ],
  HELD_BOUNCE_UNRESOLVED: [
    'admin.resellerPayouts.held_bounce',
    'An earlier transfer bounced and is not resolved',
  ],
  ROLLED_OVER_BELOW_MIN: [
    'admin.resellerPayouts.held_below_min',
    'Below the minimum; carried to next month',
  ],
};

const STEP_LABELS: Record<Step, readonly [string, string]> = {
  prepare: ['admin.resellerPayouts.prepare', 'Prepare transfers'],
  complete: ['admin.resellerPayouts.complete', 'Complete batch'],
  'mark-funded': ['admin.resellerPayouts.mark_funded', 'Mark funded'],
  cancel: ['admin.resellerPayouts.cancel_batch', 'Cancel batch'],
};

function stepsFor(status: string): Step[] {
  switch (status) {
    case 'DRAFT':
      return ['prepare', 'cancel'];
    case 'NEW':
      return ['prepare', 'complete', 'cancel'];
    case 'AWAITING_MANUAL_FUNDING':
      return ['mark-funded', 'cancel'];
    default:
      return [];
  }
}

export default function BonusPayoutsPage(): React.ReactElement {
  const { t } = useLocale();
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [detail, setDetail] = useState<BatchDetail | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const [fundedAt, setFundedAt] = useState('');
  const [bankReference, setBankReference] = useState('');

  const load = useCallback(async (): Promise<void> => {
    setError(null);
    const [list, next] = await Promise.all([
      adminApi<{ items: BatchSummary[] }>(BASE),
      adminApi<Preview>(`${BASE}/preview`),
    ]);
    if (!list.ok) {
      setError(
        list.status === 404
          ? t(
              'admin.resellerPayouts.disabled',
              'The monthly Wise payout is switched off.'
            )
          : list.error
      );
      return;
    }
    setBatches(list.data?.items ?? []);
    setPreview(next.ok ? next.data : null);
  }, [t]);

  const open = useCallback(async (batchId: string): Promise<void> => {
    const answer = await adminApi<BatchDetail>(`${BASE}/${batchId}`);
    if (answer.ok) setDetail(answer.data);
    else setError(answer.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (code: string): Promise<string | null> => {
    if (!detail || !step) return null;
    const json =
      step === 'mark-funded'
        ? {
            fundedAt: utcInputToIso(fundedAt),
            ...(bankReference.trim()
              ? { bankReference: bankReference.trim() }
              : {}),
          }
        : undefined;
    const answer = await withStepUp<{
      failures?: Array<{ resellerId: string; reason: string }>;
    }>(code, `${BASE}/${detail.id}/${step}`, json);
    // a timeout leaves the outcome unknown: reload before anything else
    await Promise.all([load(), open(detail.id)]);
    if (!answer.ok) return answer.error;
    setFailures((answer.data?.failures ?? []).map((f) => f.reason));
    return null;
  };

  const rows = (list: PreviewRow[]): React.ReactElement => (
    <ul className="space-y-1 text-sm">
      {list.map((row) => (
        <li key={row.resellerId} className="flex flex-wrap gap-2">
          <span className="font-medium">
            {row.partnerHandle ?? row.resellerId}
          </span>
          <span>{usd(row.amountUsd)}</span>
          <span className="text-muted-foreground">
            {t('admin.resellerPayouts.claims', 'Claims')}: {row.claimCount}
          </span>
          {row.reason && HELD_REASONS[row.reason] ? (
            <span className="text-amber-700">
              {t(HELD_REASONS[row.reason]![0], HELD_REASONS[row.reason]![1])}
            </span>
          ) : null}
          {row.finalSweep ? (
            <span className="text-muted-foreground">
              {t('admin.resellerPayouts.final_sweep', 'Final payout')}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-foreground">
          {t('admin.resellerPayouts.title', 'View Bonus payouts')}
        </h1>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/resellers">
            {t('admin.resellerPayouts.back', 'Back to resellers')}
          </Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(
          'admin.resellerPayouts.intro',
          'Approved bonuses of last month are drafted on the 5th and must be paid by the 10th. Pausing payouts stops Affiliate and Reseller transfers alike.'
        )}
      </p>
      <WhtNotice />
      <ErrorLine message={error} />

      {preview ? (
        <section className="space-y-3 rounded-lg border border-border bg-card p-4">
          <h2 className="font-semibold text-foreground">
            {t('admin.resellerPayouts.preview', 'Waiting for the next batch')} (
            {preview.periodKey})
          </h2>
          {preview.payouts.length === 0 && preview.held.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('admin.resellerPayouts.nothing', 'Nothing is waiting.')}
            </p>
          ) : null}
          {rows(preview.payouts)}
          {preview.held.length > 0 ? (
            <>
              <h3 className="text-sm font-medium text-foreground">
                {t('admin.resellerPayouts.held', 'Held back')}
              </h3>
              {rows(preview.held)}
            </>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-semibold text-foreground">
          {t('admin.resellerPayouts.batches', 'Batches')}
        </h2>
        {batches.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('admin.resellerPayouts.no_batches', 'No batch yet.')}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {batches.map((batch) => (
              <li
                key={batch.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
              >
                <span className="font-medium">{batch.batchNumber}</span>
                <StatusBadge status={batch.status} />
                <span>
                  {usd(batch.totalUsd)} / {batch.itemCount}
                </span>
                <span className="text-muted-foreground">
                  {fmtDateTime(batch.createdAt)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setFailures([]);
                    void open(batch.id);
                  }}
                >
                  {t('admin.resellerPayouts.open', 'Open')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {detail ? (
        <section className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold text-foreground">
              {detail.batchNumber}
            </h2>
            <StatusBadge status={detail.status} />
            <span className="text-sm">{usd(detail.totalUsd)}</span>
          </div>
          <ul className="space-y-2 text-sm">
            {detail.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2"
              >
                <span className="font-medium">{item.partnerHandle}</span>
                <span>{usd(item.amountUsd)}</span>
                <StatusBadge status={item.status} />
                {item.transfer ? (
                  <span className="text-muted-foreground">
                    Wise {item.transfer.wiseTransferId ?? '-'} (
                    {item.transfer.currentState})
                  </span>
                ) : null}
                {item.failureReason ? (
                  <span className="text-red-600">{item.failureReason}</span>
                ) : null}
                {item.transfer?.hasActiveIssues ? (
                  <span className="text-red-600">
                    {t(
                      'admin.resellerPayouts.needs_attention',
                      'Needs attention in Wise'
                    )}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
          {failures.length > 0 ? (
            <ul role="alert" className="text-sm text-red-600">
              {failures.map((reason, index) => (
                <li key={index}>{reason}</li>
              ))}
            </ul>
          ) : null}
          {detail.status === 'AWAITING_MANUAL_FUNDING' &&
          detail.payInDetails ? (
            <div className="space-y-1">
              <h3 className="text-sm font-medium">
                {t(
                  'admin.resellerPayouts.pay_in',
                  'Send the money to Wise with these details'
                )}
              </h3>
              <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
                {JSON.stringify(detail.payInDetails, null, 2)}
              </pre>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {stepsFor(detail.status).map((next) => (
              <Button
                key={next}
                type="button"
                size="sm"
                variant={next === 'cancel' ? 'destructive' : 'default'}
                onClick={() => setStep(next)}
              >
                {t(STEP_LABELS[next][0], STEP_LABELS[next][1])}
              </Button>
            ))}
          </div>
        </section>
      ) : null}

      <ActionDialog
        open={step !== null}
        title={step ? t(STEP_LABELS[step][0], STEP_LABELS[step][1]) : ''}
        description={detail?.batchNumber ?? ''}
        submitLabel={step ? t(STEP_LABELS[step][0], STEP_LABELS[step][1]) : ''}
        destructive={step === 'cancel'}
        stepUp
        submitDisabled={step === 'mark-funded' && !fundedAt}
        onClose={() => setStep(null)}
        onSubmit={run}
      >
        {step === 'mark-funded' ? (
          <div className="space-y-3">
            <Field
              label={t('admin.resellerPayouts.funded_at', 'Funded at (UTC)')}
              htmlFor="fundedAt"
            >
              <Input
                id="fundedAt"
                type="datetime-local"
                value={fundedAt}
                onChange={(e) => setFundedAt(e.target.value)}
              />
            </Field>
            <Field
              label={t(
                'admin.resellerPayouts.bank_reference',
                'Bank reference'
              )}
              htmlFor="bankReference"
            >
              <Input
                id="bankReference"
                value={bankReference}
                onChange={(e) => setBankReference(e.target.value)}
              />
            </Field>
          </div>
        ) : null}
      </ActionDialog>
    </div>
  );
}
