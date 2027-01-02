'use client';

/**
 * Admin: one remittance order (Milestone 4c): the proof, the disputes, the history, and the
 * decision. Confirming needs the float still held; a late proof's was already released, so it can
 * only be rejected here (taking the money again is the force-deduct flow, not built yet).
 *
 * @module app/admin/remittance/orders/[reference]/page
 */

import React, { use, useCallback, useEffect, useState } from 'react';

import {
  ActionDialog,
  ErrorLine,
  Field,
  StatusBadge,
} from '@/app/admin/resellers/_lib/ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

import {
  adminApi,
  fmtDateTime,
  idempotencyHeader,
  openProof,
  REMIT_API,
  remitStepUp,
} from '../../_lib/api';
import { ProofFlags, type ProofFacts } from '../../_lib/ui';

interface Order {
  reference: string;
  status: string;
  reserveState: string;
  countryCode: string;
  currency: string;
  localAmount: string;
  uniqueCode: number | null;
  actualReceivedLocal: string | null;
  retailPriceUsd: string;
  settlementDebitUsdt: string;
  durationDays: number;
  createdAt: string;
  slaDeadlineAt: string | null;
  pendingClearingUntil: string | null;
  confirmedAt: string | null;
  confirmedByType: string | null;
  customerEmail: string | null;
  agent: { id: string; agentHandle: string };
  account: {
    railCode: string;
    bankOrWalletName: string;
    displayLabelMasked: string;
  };
  proof: ProofFacts | null;
  disputes: Array<{
    kind: string;
    reasonCode: string;
    notes: string | null;
    status: string;
    resolutionSummary: string | null;
    createdAt: string;
  }>;
  history: Array<{
    action: string;
    actorRole: string;
    reason: string | null;
    createdAt: string;
  }>;
}

const CONFIRMABLE = [
  'UNDER_REVIEW',
  'PENDING_CLEARING',
  'DISPUTED',
  'URGENT_DISPUTE',
];
const REJECTABLE = ['DISPUTED', 'URGENT_DISPUTE'];

const Item = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement => (
  <div>
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd>{children}</dd>
  </div>
);

export default function RemittanceOrderPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}): React.ReactElement {
  const { reference } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<'confirm' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [fraud, setFraud] = useState(false);

  const load = useCallback(async () => {
    const answer = await adminApi<Order>(
      `${REMIT_API}/orders/${encodeURIComponent(reference)}`
    );
    if (answer.ok && answer.data) {
      setOrder(answer.data);
      setError(null);
    } else setError(answer.error);
  }, [reference]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!order) {
    return error ? <ErrorLine message={error} /> : <p>Loading...</p>;
  }

  const held = order.reserveState === 'HELD';
  const canConfirm = held && CONFIRMABLE.includes(order.status);
  const canReject = REJECTABLE.includes(order.status);

  const close = (): void => {
    setAction(null);
    setReason('');
    setFraud(false);
  };

  const decide = async (code: string): Promise<string | null> => {
    if (!action) return null;
    const answer = await remitStepUp(
      code,
      `${REMIT_API}/orders/${encodeURIComponent(reference)}/resolve`,
      {
        action,
        reason,
        ...(action === 'reject' && fraud ? { fraud: true } : {}),
      },
      'POST',
      idempotencyHeader()
    );
    if (!answer.ok) return answer.error;
    await load();
    return null;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold">{order.reference}</h2>
        <StatusBadge status={order.status} />
        <span className="text-sm text-muted-foreground">
          float {order.reserveState}
        </span>
        <ProofFlags proof={order.proof} />
      </div>
      <ErrorLine message={error} />

      <Card>
        <CardHeader>
          <CardTitle>Order</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            <Item label="Amount asked">
              {order.localAmount} {order.currency}
              {order.uniqueCode !== null ? ` (code ${order.uniqueCode})` : ''}
            </Item>
            <Item label="Amount found">{order.actualReceivedLocal ?? '-'}</Item>
            <Item label="Price">${order.retailPriceUsd}</Item>
            <Item label="Agent owes">{order.settlementDebitUsdt} USDT</Item>
            <Item label="Pass">{order.durationDays} days</Item>
            <Item label="Customer">{order.customerEmail ?? '-'}</Item>
            <Item label="Agent">{order.agent.agentHandle}</Item>
            <Item label="Account">
              {order.account.bankOrWalletName}{' '}
              {order.account.displayLabelMasked}
            </Item>
            <Item label="Created">{fmtDateTime(order.createdAt)}</Item>
            <Item label="Deadline">{fmtDateTime(order.slaDeadlineAt)}</Item>
            <Item label="Pending clearing until">
              {fmtDateTime(order.pendingClearingUntil)}
            </Item>
            <Item label="Confirmed">
              {order.confirmedAt
                ? `${fmtDateTime(order.confirmedAt)} (${order.confirmedByType})`
                : '-'}
            </Item>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Proof</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {order.proof ? (
            <>
              <p>
                Bank reference <strong>{order.proof.referenceId}</strong>, paid{' '}
                {fmtDateTime(order.proof.declaredPaidAt)}
              </p>
              {order.proof.hasFile ? (
                <Button
                  variant="outline"
                  onClick={() => void openProof(reference).then(setError)}
                >
                  Open the file
                </Button>
              ) : (
                <p className="text-muted-foreground">
                  File deleted (retention).
                </p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">No proof yet.</p>
          )}
        </CardContent>
      </Card>

      {order.disputes.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Disputes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {order.disputes.map((dispute) => (
              <p key={dispute.createdAt}>
                <StatusBadge status={dispute.status} /> {dispute.kind} /{' '}
                {dispute.reasonCode}
                {dispute.notes ? `: ${dispute.notes}` : ''}
                {dispute.resolutionSummary
                  ? ` (${dispute.resolutionSummary})`
                  : ''}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button disabled={!canConfirm} onClick={() => setAction('confirm')}>
          Confirm payment
        </Button>
        <Button
          variant="destructive"
          disabled={!canReject}
          onClick={() => setAction('reject')}
        >
          Reject
        </Button>
      </div>
      {order.status === 'DISPUTED' && !held ? (
        <p className="text-sm text-muted-foreground">
          Late proof: the agent&apos;s float was released when the order
          expired, so it can only be rejected here. Taking the money needs the
          force-deduct flow, which is not built yet.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {order.history.map((entry) => (
            <p key={`${entry.action}-${entry.createdAt}`}>
              {fmtDateTime(entry.createdAt)} · {entry.actorRole} ·{' '}
              {entry.action}
              {entry.reason ? ` · ${entry.reason}` : ''}
            </p>
          ))}
        </CardContent>
      </Card>

      <ActionDialog
        open={action !== null}
        title={
          action === 'reject'
            ? 'Reject the payment'
            : 'Confirm the payment was received'
        }
        description={
          action === 'reject'
            ? 'The float goes back to the agent and the order closes.'
            : 'The agent is charged and the customer gets PRO.'
        }
        submitLabel={action === 'reject' ? 'Reject' : 'Confirm'}
        destructive={action === 'reject'}
        stepUp
        submitDisabled={reason.trim() === ''}
        onClose={close}
        onSubmit={decide}
      >
        <Field label="Reason" htmlFor="decision-reason">
          <Input
            id="decision-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {action === 'reject' ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={fraud}
              onChange={(event) => setFraud(event.target.checked)}
            />
            The proof is fake (record it)
          </label>
        ) : null}
      </ActionDialog>
    </div>
  );
}
