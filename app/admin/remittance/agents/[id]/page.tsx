'use client';

/**
 * Admin: one remittance agent (Milestone 4c): credit review, status and receiving accounts.
 * An account number is shown only on an explicit, audited reveal (for the micro-test transfer).
 *
 * @module app/admin/remittance/agents/[id]/page
 */

import React, { use, useCallback, useEffect, useState } from 'react';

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

import { adminApi, fmtDateTime, REMIT_API, remitStepUp } from '../../_lib/api';

interface Agent {
  agentHandle: string;
  legalName: string;
  countryCode: string;
  status: string;
  creditTier: string;
  staticScore: number;
  dynamicScore: number;
  wallet: {
    lockedDepositUsdt: string;
    availableFloatUsdt: string;
    pendingReservedUsdt: string;
  } | null;
  ledgerDrift: unknown[];
  railAccounts: Array<{
    id: string;
    railCode: string;
    bankOrWalletName: string;
    holderNameLegal: string;
    displayLabelMasked: string;
    status: string;
  }>;
  creditReviews: Array<{
    id: string;
    decision: string;
    reviewType: string;
    staticScore: number | null;
    notes: string | null;
    createdAt: string;
  }>;
}

type Dialog =
  | { kind: 'status'; action: 'activate' | 'suspend' | 'terminate' }
  | {
      kind: 'rail';
      id: string;
      action: 'verify' | 'freeze' | 'retire' | 'reveal';
    }
  | { kind: 'review' };

export default function RemittanceAgentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): React.ReactElement {
  const { id } = use(params);
  const [agent, setAgent] = useState<Agent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState('');
  const [decision, setDecision] = useState('APPROVED_C');
  const [score, setScore] = useState('');
  const [revealed, setRevealed] = useState<string | null>(null);

  const base = `${REMIT_API}/agents/${encodeURIComponent(id)}`;

  const load = useCallback(async () => {
    const answer = await adminApi<Agent>(base);
    if (answer.ok && answer.data) {
      setAgent(answer.data);
      setError(null);
    } else setError(answer.error);
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!agent) {
    return error ? <ErrorLine message={error} /> : <p>Loading...</p>;
  }

  const closeDialog = (): void => {
    setDialog(null);
    setReason('');
    setScore('');
  };

  const submit = async (code: string): Promise<string | null> => {
    if (!dialog) return null;
    if (dialog.kind === 'review') {
      const answer = await remitStepUp(code, `${base}/credit-review`, {
        reviewType: agent.creditTier === 'REJECTED' ? 'ONBOARDING' : 'PERIODIC',
        scoreBreakdown: { note: reason },
        decision,
        ...(score.trim() === '' ? {} : { staticScore: Number(score) }),
        ...(reason.trim() === '' ? {} : { notes: reason.trim() }),
      });
      if (!answer.ok) return answer.error;
    } else if (dialog.kind === 'status') {
      const answer = await remitStepUp(code, `${base}/status`, {
        action: dialog.action,
        reason,
      });
      if (!answer.ok) return answer.error;
    } else {
      const answer = await remitStepUp<{ accountIdentifier?: string }>(
        code,
        `${base}/rail-accounts/${encodeURIComponent(dialog.id)}`,
        {
          action: dialog.action,
          reason,
          ...(dialog.action === 'verify' ? { microTestPassed: true } : {}),
        }
      );
      if (!answer.ok) return answer.error;
      if (dialog.action === 'reveal') {
        setRevealed(answer.data?.accountIdentifier ?? null);
      }
    }
    await load();
    return null;
  };

  const title =
    dialog?.kind === 'review'
      ? 'Credit review'
      : dialog
        ? `${dialog.action} ${dialog.kind === 'rail' ? 'account' : 'agent'}`
        : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold">
          {agent.agentHandle} ({agent.countryCode})
        </h2>
        <StatusBadge status={agent.status} />
        <span className="text-sm">
          tier {agent.creditTier}, scores {agent.staticScore}/
          {agent.dynamicScore}
        </span>
      </div>
      <p className="text-sm">{agent.legalName}</p>
      <ErrorLine message={error} />
      {agent.ledgerDrift.length > 0 ? (
        <p role="alert" className="text-sm text-red-600">
          The wallet does not match the ledger:{' '}
          {JSON.stringify(agent.ledgerDrift)}
        </p>
      ) : null}
      <p className="text-sm">
        Deposit {agent.wallet?.lockedDepositUsdt ?? '-'} · Float{' '}
        {agent.wallet?.availableFloatUsdt ?? '-'} · Reserved{' '}
        {agent.wallet?.pendingReservedUsdt ?? '-'} USDT
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setDialog({ kind: 'review' })}>
          Record credit review
        </Button>
        {(['activate', 'suspend', 'terminate'] as const).map((action) => (
          <Button
            key={action}
            variant={action === 'activate' ? 'default' : 'destructive'}
            onClick={() => setDialog({ kind: 'status', action })}
          >
            {action}
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Receiving accounts</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {agent.railAccounts.length === 0 ? (
            <p className="text-muted-foreground">None added yet.</p>
          ) : null}
          {agent.railAccounts.map((account) => (
            <div
              key={account.id}
              className="flex flex-wrap items-center gap-2 border-b border-border pb-2"
            >
              <StatusBadge status={account.status} />
              <span>
                {account.railCode} · {account.bankOrWalletName} ·{' '}
                {account.holderNameLegal} · {account.displayLabelMasked}
              </span>
              {(['verify', 'freeze', 'retire', 'reveal'] as const).map(
                (action) => (
                  <Button
                    key={action}
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDialog({ kind: 'rail', id: account.id, action })
                    }
                  >
                    {action}
                  </Button>
                )
              )}
            </div>
          ))}
          {revealed ? (
            <p>
              Account number: <strong>{revealed}</strong>{' '}
              <button className="underline" onClick={() => setRevealed(null)}>
                hide
              </button>
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Credit reviews</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {agent.creditReviews.map((review) => (
            <p key={review.id}>
              {fmtDateTime(review.createdAt)} · {review.reviewType} ·{' '}
              {review.decision} · score {review.staticScore ?? '-'}
              {review.notes ? ` · ${review.notes}` : ''}
            </p>
          ))}
        </CardContent>
      </Card>

      <ActionDialog
        open={dialog !== null}
        title={title}
        submitLabel="Submit"
        stepUp
        submitDisabled={dialog?.kind !== 'review' && reason.trim() === ''}
        onClose={closeDialog}
        onSubmit={submit}
      >
        {dialog?.kind === 'review' ? (
          <>
            <Field label="Decision" htmlFor="review-decision">
              <select
                id="review-decision"
                className={selectClass}
                value={decision}
                onChange={(event) => setDecision(event.target.value)}
              >
                {[
                  'APPROVED_A',
                  'APPROVED_B',
                  'APPROVED_C',
                  'HOLD',
                  'REJECT',
                ].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Static score (0..100)"
              htmlFor="review-score"
              hint="Tier A needs 80, B 65, C 50."
            >
              <Input
                id="review-score"
                inputMode="numeric"
                value={score}
                onChange={(event) => setScore(event.target.value)}
              />
            </Field>
          </>
        ) : null}
        <Field
          label={dialog?.kind === 'review' ? 'Notes' : 'Reason'}
          htmlFor="agent-reason"
        >
          <Input
            id="agent-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {dialog?.kind === 'rail' && dialog.action === 'verify' ? (
          <p className="text-sm text-muted-foreground">
            Submit only after the micro-test transfer arrived under the holder
            name shown.
          </p>
        ) : null}
      </ActionDialog>
    </div>
  );
}
