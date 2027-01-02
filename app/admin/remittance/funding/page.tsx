'use client';

/**
 * Admin: agent top-ups and withdrawals (Milestone 4c). A top-up is credited only after the transfer
 * is verified (USDT: TRON confirmations and the KYT result); a withdrawal destination is shown only
 * on an explicit, audited reveal.
 *
 * @module app/admin/remittance/funding/page
 */

import React, { useCallback, useEffect, useState } from 'react';

import {
  ActionDialog,
  ErrorLine,
  Field,
  selectClass,
  StatusBadge,
} from '@/app/admin/resellers/_lib/ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

import {
  adminApi,
  fmtDateTime,
  idempotencyHeader,
  REMIT_API,
  remitStepUp,
} from '../_lib/api';

interface Topup {
  id: string;
  agentId: string;
  batchReference: string;
  rail: string;
  txHashOrProviderRef: string;
  destinationAddressOrRef: string;
  expectedUsdValue: string;
  netReceivedUsdt: string | null;
  status: string;
  createdAt: string;
}

interface Withdrawal {
  id: string;
  agentId: string;
  requestedUsdt: string;
  rail: string;
  status: string;
  createdAt: string;
}

type Dialog =
  | { kind: 'topup-confirm'; row: Topup }
  | { kind: 'topup-reject'; row: Topup }
  | {
      kind: 'wd';
      action: 'approve' | 'mark-paid' | 'reject' | 'reveal';
      row: Withdrawal;
    };

const OPEN_TOPUPS = ['SUBMITTED', 'VERIFYING', 'KYT_HOLD'];

const CONFIRM_FIELDS = [
  ['netReceivedUsdt', 'Net received (USDT)'],
  ['allocatedToLockedUsdt', 'To security deposit'],
  ['allocatedToFloatUsdt', 'To float'],
  ['transferFeeUsd', 'Transfer fee (USD)'],
] as const;

export default function RemittanceFundingPage(): React.ReactElement {
  const [topups, setTopups] = useState<Topup[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [kyt, setKyt] = useState('CLEAN');
  const [revealed, setRevealed] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      adminApi<Topup[]>(`${REMIT_API}/topups`),
      adminApi<Withdrawal[]>(`${REMIT_API}/withdrawals`),
    ]);
    setTopups(a.data ?? []);
    setWithdrawals(b.data ?? []);
    setError(a.error ?? b.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (name: string, value: string): void =>
    setFields((current) => ({ ...current, [name]: value }));

  const close = (): void => {
    setDialog(null);
    setFields({});
  };

  const submit = async (code: string): Promise<string | null> => {
    if (!dialog) return null;
    let answer;
    if (dialog.kind === 'topup-confirm') {
      const usdt = dialog.row.rail === 'USDT';
      answer = await remitStepUp(
        code,
        `${REMIT_API}/topups/${dialog.row.id}/confirm`,
        {
          ...Object.fromEntries(
            CONFIRM_FIELDS.map(([name]) => [name, (fields[name] ?? '').trim()])
          ),
          ...(usdt
            ? {
                kytResult: kyt,
                confirmations: Number(fields['confirmations'] ?? ''),
              }
            : {}),
          ...(fields['note'] ? { note: fields['note'] } : {}),
        },
        'POST',
        idempotencyHeader()
      );
    } else if (dialog.kind === 'topup-reject') {
      answer = await remitStepUp(
        code,
        `${REMIT_API}/topups/${dialog.row.id}/reject`,
        { reason: fields['reason'] ?? '' }
      );
    } else {
      const { action, row } = dialog;
      const url = `${REMIT_API}/withdrawals/${row.id}/${action}`;
      if (action === 'reveal') {
        const shown = await remitStepUp<{ destination: string }>(code, url, {
          reason: fields['reason'] ?? '',
        });
        if (!shown.ok) return shown.error;
        setRevealed(shown.data?.destination ?? null);
        await load();
        return null;
      }
      answer = await remitStepUp(
        code,
        url,
        action === 'approve'
          ? {}
          : action === 'reject'
            ? { reason: fields['reason'] ?? '' }
            : {
                txHashOrRef: (fields['txHashOrRef'] ?? '').trim(),
                feeUsdt: (fields['feeUsdt'] ?? '').trim(),
              },
        'POST',
        idempotencyHeader()
      );
    }
    if (!answer.ok) return answer.error;
    await load();
    return null;
  };

  const needsReason =
    dialog?.kind === 'topup-reject' ||
    (dialog?.kind === 'wd' &&
      (dialog.action === 'reject' || dialog.action === 'reveal'));

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">Top-ups & withdrawals</h2>
      <ErrorLine message={error} />
      {revealed ? (
        <p className="text-sm">
          Destination: <strong className="break-all">{revealed}</strong>{' '}
          <button className="underline" onClick={() => setRevealed(null)}>
            hide
          </button>
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Top-ups</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {topups.length === 0 ? (
            <p className="text-muted-foreground">None.</p>
          ) : null}
          {topups.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center gap-2 border-b border-border pb-2"
            >
              <StatusBadge status={row.status} />
              <span>
                {row.batchReference} · {row.rail} · expected $
                {row.expectedUsdValue} · {fmtDateTime(row.createdAt)}
                <span className="block break-all text-muted-foreground">
                  ref {row.txHashOrProviderRef} → {row.destinationAddressOrRef}
                </span>
              </span>
              {OPEN_TOPUPS.includes(row.status) ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => setDialog({ kind: 'topup-confirm', row })}
                  >
                    Credit
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setDialog({ kind: 'topup-reject', row })}
                  >
                    Reject
                  </Button>
                </>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Withdrawals</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {withdrawals.length === 0 ? (
            <p className="text-muted-foreground">None.</p>
          ) : null}
          {withdrawals.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center gap-2 border-b border-border pb-2"
            >
              <StatusBadge status={row.status} />
              <span>
                {row.requestedUsdt} USDT · {row.rail} ·{' '}
                {fmtDateTime(row.createdAt)}
              </span>
              {['REQUESTED', 'APPROVED'].includes(row.status)
                ? (
                    [
                      row.status === 'REQUESTED' ? 'approve' : 'mark-paid',
                      'reveal',
                      'reject',
                    ] as const
                  ).map((action) => (
                    <Button
                      key={action}
                      size="sm"
                      variant={action === 'reject' ? 'destructive' : 'outline'}
                      onClick={() => setDialog({ kind: 'wd', action, row })}
                    >
                      {action}
                    </Button>
                  ))
                : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <ActionDialog
        open={dialog !== null}
        title={
          dialog?.kind === 'topup-confirm'
            ? 'Credit the top-up'
            : dialog?.kind === 'topup-reject'
              ? 'Reject the top-up'
              : dialog
                ? `Withdrawal: ${dialog.action}`
                : ''
        }
        description={
          dialog?.kind === 'topup-confirm'
            ? 'Only after the transfer is in the treasury account.'
            : undefined
        }
        submitLabel="Submit"
        stepUp
        submitDisabled={needsReason && !(fields['reason'] ?? '').trim()}
        onClose={close}
        onSubmit={submit}
      >
        {dialog?.kind === 'topup-confirm' ? (
          <>
            {CONFIRM_FIELDS.map(([name, label]) => (
              <Field key={name} label={label} htmlFor={name}>
                <Input
                  id={name}
                  inputMode="decimal"
                  value={fields[name] ?? ''}
                  onChange={(event) => set(name, event.target.value)}
                />
              </Field>
            ))}
            {dialog.row.rail === 'USDT' ? (
              <>
                <Field label="TRON confirmations" htmlFor="confirmations">
                  <Input
                    id="confirmations"
                    inputMode="numeric"
                    value={fields['confirmations'] ?? ''}
                    onChange={(event) =>
                      set('confirmations', event.target.value)
                    }
                  />
                </Field>
                <Field label="KYT result" htmlFor="kyt">
                  <select
                    id="kyt"
                    className={selectClass}
                    value={kyt}
                    onChange={(event) => setKyt(event.target.value)}
                  >
                    <option value="CLEAN">CLEAN</option>
                    <option value="FLAGGED">FLAGGED (hold the money)</option>
                  </select>
                </Field>
              </>
            ) : null}
            <Field label="Note" htmlFor="note">
              <Input
                id="note"
                value={fields['note'] ?? ''}
                onChange={(event) => set('note', event.target.value)}
              />
            </Field>
          </>
        ) : null}
        {needsReason ? (
          <Field label="Reason" htmlFor="reason">
            <Input
              id="reason"
              value={fields['reason'] ?? ''}
              onChange={(event) => set('reason', event.target.value)}
            />
          </Field>
        ) : null}
        {dialog?.kind === 'wd' && dialog.action === 'mark-paid' ? (
          <>
            <Field label="Transaction hash or reference" htmlFor="txHashOrRef">
              <Input
                id="txHashOrRef"
                value={fields['txHashOrRef'] ?? ''}
                onChange={(event) => set('txHashOrRef', event.target.value)}
              />
            </Field>
            <Field label="Fee (USDT), 0 if none" htmlFor="feeUsdt">
              <Input
                id="feeUsdt"
                inputMode="decimal"
                value={fields['feeUsdt'] ?? ''}
                onChange={(event) => set('feeUsdt', event.target.value)}
              />
            </Field>
          </>
        ) : null}
      </ActionDialog>
    </div>
  );
}
