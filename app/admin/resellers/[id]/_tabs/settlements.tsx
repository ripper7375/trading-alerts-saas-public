'use client';

/**
 * Wholesale Settlements & Unlock tab. Two steps (C-10):
 *   1. "Record payment": slip and / or transaction reference + the unpaid codes it pays for.
 *      No authenticator code; nothing is unlocked.
 *   2. "Confirm & unlock": the amounts the admin verified + a fresh authenticator code. The code
 *      is traded for a one-call Step-Up token and the call goes to money-service.
 * Plus reject (releases the codes) and refund (Step-Up).
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  SOURCE_WALLET_MISMATCH,
  TRON_ADDRESS_PATTERN,
  USDT_TRC20_METHOD,
  normalizeTxid,
} from '@/lib/reseller/usdt';

import {
  adminApi,
  fmtBatch,
  fmtDateTime,
  ictDateTime,
  usd,
  utcInputToIso,
  withStepUp,
} from '../../_lib/api';
import type { CodeDto, ContractDto, SettlementDto } from '../../_lib/types';
import { ActionDialog, Field, StatusBadge, selectClass } from '../../_lib/ui';

interface Props {
  resellerId: string;
  contracts: ContractDto[];
  settlements: SettlementDto[];
  reload: () => Promise<void>;
}

/** Now, in the form a `datetime-local` field takes; the field is in UTC. */
const nowUtcInput = (): string => new Date().toISOString().slice(0, 16);

export function SettlementsTab({
  resellerId,
  contracts,
  settlements,
  reload,
}: Props): React.ReactElement {
  const base = `/api/admin/resellers/${resellerId}`;
  const active = contracts.filter((c) => c.status === 'ACTIVE');
  const [message, setMessage] = useState<string | null>(null);

  // create
  const [creating, setCreating] = useState(false);
  const [contractId, setContractId] = useState('');
  const [method, setMethod] = useState('SKRILL');
  const [txRef, setTxRef] = useState('');
  const [sourceAddress, setSourceAddress] = useState('');
  const [queueOnly, setQueueOnly] = useState(false);
  const [slip, setSlip] = useState<File | null>(null);
  const [unpaid, setUnpaid] = useState<CodeDto[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // confirm / refund / reject
  const [confirming, setConfirming] = useState<SettlementDto | null>(null);
  const [received, setReceived] = useState('');
  const [paidAt, setPaidAt] = useState(nowUtcInput());
  const [currency, setCurrency] = useState('USD');
  const [valueThb, setValueThb] = useState('');
  const [refunding, setRefunding] = useState<SettlementDto | null>(null);
  const [refundReason, setRefundReason] = useState('ADMIN_ERROR');
  const [refundNotes, setRefundNotes] = useState('');
  const [rejecting, setRejecting] = useState<SettlementDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const openCreate = async (): Promise<void> => {
    const first = active[0];
    setContractId(first?.id ?? '');
    setTxRef('');
    setSourceAddress('');
    setSlip(null);
    setPicked(new Set());
    const r = await adminApi<{ codes: CodeDto[] }>(
      `${base}/codes?status=PENDING_PAYMENT&pageSize=50`
    );
    setUnpaid((r.data?.codes ?? []).filter((c) => c.settlementId === null));
    setCreating(true);
  };

  const unitPrice =
    active.find((c) => c.id === contractId)?.wholesalePriceUsd ?? '0';
  const total = (Number(unitPrice) * picked.size).toFixed(2);

  const isUsdt = method === USDT_TRC20_METHOD;
  const txidOk = !isUsdt || normalizeTxid(txRef) !== null;
  const sourceOk =
    !isUsdt ||
    sourceAddress.trim() === '' ||
    TRON_ADDRESS_PATTERN.test(sourceAddress.trim());

  // the queue: what still has to be checked, oldest activation batch first
  const shown = queueOnly
    ? settlements
        .filter((s) => s.status === 'PENDING_VERIFICATION' && s.cutoffBatchDate)
        .sort((a, b) =>
          (a.cutoffBatchDate ?? '').localeCompare(b.cutoffBatchDate ?? '')
        )
    : settlements;

  const viewSlip = async (s: SettlementDto): Promise<void> => {
    const r = await adminApi<{ url: string }>(
      `/api/admin/resellers/settlements/${s.id}/slip`
    );
    if (r.ok && r.data) window.open(r.data.url, '_blank', 'noopener');
    else setMessage(r.error);
  };

  return (
    <div className="space-y-4">
      {message ? (
        <p className="rounded border bg-muted px-3 py-2 text-sm" role="status">
          {message}
        </p>
      ) : null}
      <div>
        <Button
          disabled={active.length === 0}
          onClick={() => void openCreate()}
        >
          Record wholesale payment
        </Button>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Settlements</CardTitle>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              data-testid="activation-queue-filter"
              checked={queueOnly}
              onChange={(e) => setQueueOnly(e.target.checked)}
            />
            10:00 ICT activation queue only
          </label>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Reference</th>
                <th className="px-4 py-2">Codes</th>
                <th className="px-4 py-2">Due</th>
                <th className="px-4 py-2">Received</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Created</th>
                <th className="px-4 py-2">Activation batch</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="px-4 py-2 font-mono">
                    {s.reference}
                    <div className="text-xs text-muted-foreground">
                      {s.paymentMethod}{' '}
                      <span className="break-all">
                        {s.externalTransactionRef ?? ''}
                      </span>
                    </div>
                    {s.txSourceAddress ? (
                      <div className="text-xs text-muted-foreground">
                        From {s.txSourceAddress}
                      </div>
                    ) : null}
                    {s.needsReviewReason === SOURCE_WALLET_MISMATCH ? (
                      <div role="alert" className="text-xs text-red-600">
                        Sending wallet differs from the registered one
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">
                    {s.codeCount} x {usd(s.unitWholesalePriceUsd)}
                  </td>
                  <td className="px-4 py-2">{usd(s.totalAmountUsd)}</td>
                  <td className="px-4 py-2">{usd(s.amountReceivedUsd)}</td>
                  <td className="px-4 py-2">
                    <StatusBadge status={s.status} />
                  </td>
                  <td className="px-4 py-2">{fmtDateTime(s.createdAt)}</td>
                  <td className="px-4 py-2">{fmtBatch(s.cutoffBatchDate)}</td>
                  <td className="space-x-2 px-4 py-2 text-right">
                    {s.hasSlip ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void viewSlip(s)}
                      >
                        Slip
                      </Button>
                    ) : null}
                    {s.status === 'PENDING_VERIFICATION' ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          setReceived(s.totalAmountUsd);
                          setPaidAt(nowUtcInput());
                          setCurrency('USD');
                          setValueThb('');
                          setConfirming(s);
                        }}
                      >
                        Confirm &amp; unlock
                      </Button>
                    ) : null}
                    {s.status === 'PENDING_VERIFICATION' ||
                    s.status === 'NEEDS_REVIEW' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setRejectReason('');
                          setRejecting(s);
                        }}
                      >
                        Reject
                      </Button>
                    ) : null}
                    {s.status === 'CONFIRMED' ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setRefundReason('ADMIN_ERROR');
                          setRefundNotes('');
                          setRefunding(s);
                        }}
                      >
                        Refund
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No settlements yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <ActionDialog
        open={creating}
        title="Record wholesale payment"
        description="Attach the payment slip and / or enter the transaction reference, then choose the unpaid codes it pays for. This does not unlock anything yet."
        submitLabel="Record payment"
        submitDisabled={
          !contractId ||
          picked.size === 0 ||
          (isUsdt ? !txidOk || !sourceOk : !slip && !txRef.trim())
        }
        onClose={() => setCreating(false)}
        onSubmit={async () => {
          const form = new FormData();
          form.set('contractId', contractId);
          form.set('paymentMethod', method);
          if (txRef.trim()) form.set('externalTransactionRef', txRef.trim());
          if (isUsdt && sourceAddress.trim())
            form.set('sourceAddress', sourceAddress.trim());
          form.set('codeIds', JSON.stringify([...picked]));
          if (slip) form.set('file', slip);
          const r = await adminApi(`${base}/settlements`, { form });
          if (!r.ok) return r.error;
          setMessage('Payment recorded. Confirm it to unlock the codes.');
          await reload();
          return null;
        }}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Contract" htmlFor="s-contract">
            <select
              id="s-contract"
              className={selectClass}
              value={contractId}
              onChange={(e) => {
                setContractId(e.target.value);
                setPicked(new Set());
              }}
            >
              {active.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.contractNumber}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Paid with" htmlFor="s-method">
            <select
              id="s-method"
              className={selectClass}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="SKRILL">Skrill</option>
              <option value="WISE">Wise</option>
              <option value="USDT_TRC20">USDT (TRC-20)</option>
            </select>
          </Field>
          <Field
            label={isUsdt ? 'TXID (64 hex, required)' : 'Transaction reference'}
            htmlFor="s-ref"
          >
            <Input
              id="s-ref"
              value={txRef}
              onChange={(e) => setTxRef(e.target.value)}
            />
          </Field>
          {isUsdt ? (
            <Field label="Sending wallet (TRC-20)" htmlFor="s-source">
              <Input
                id="s-source"
                value={sourceAddress}
                onChange={(e) => setSourceAddress(e.target.value)}
              />
            </Field>
          ) : null}
          <Field
            label="Payment slip (JPEG / PNG / WebP, 4 MB max)"
            htmlFor="s-slip"
          >
            <input
              id="s-slip"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setSlip(e.target.files?.[0] ?? null)}
            />
          </Field>
        </div>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded border p-2 text-sm">
          {unpaid.filter((c) => c.contractId === contractId).length === 0 ? (
            <p className="text-muted-foreground">No unpaid codes available.</p>
          ) : null}
          {unpaid
            .filter((c) => c.contractId === contractId)
            .map((c) => (
              <label key={c.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={picked.has(c.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(c.id);
                    else next.delete(c.id);
                    setPicked(next);
                  }}
                />
                <span className="font-mono">{c.sequenceLabel}</span>
                {c.claimedAt ? (
                  <span className="text-xs font-medium text-amber-600">
                    buyer waiting
                  </span>
                ) : null}
              </label>
            ))}
        </div>
        <p className="text-sm">
          {picked.size} code(s) at {usd(unitPrice)} ={' '}
          <strong>{usd(total)}</strong>
        </p>
      </ActionDialog>

      <ActionDialog
        open={confirming !== null}
        title={`Confirm ${confirming?.reference ?? ''} and unlock the codes`}
        description={
          confirming
            ? `${confirming.codeCount} code(s) at ${usd(confirming.unitWholesalePriceUsd)}. The cash received must cover ${usd(confirming.totalAmountUsd)}; there is no shortfall waiver.`
            : ''
        }
        submitLabel="Confirm & unlock"
        stepUp
        submitDisabled={
          !received ||
          !paidAt ||
          currency.length !== 3 ||
          (valueThb !== '' && !(Number(valueThb) > 0))
        }
        onClose={() => setConfirming(null)}
        onSubmit={async (code) => {
          if (!confirming) return null;
          const r = await withStepUp(
            code,
            `/api/admin/resellers/settlements/${confirming.id}/confirm`,
            {
              expectedUnitPriceUsd: Number(confirming.unitWholesalePriceUsd),
              amountReceivedUsd: Number(received),
              paidAt: utcInputToIso(paidAt),
              receivedCurrency: currency.toUpperCase(),
              ...(valueThb === '' ? {} : { valueThb: Number(valueThb) }),
            }
          );
          if (!r.ok) {
            if (r.code === 'PRICE_CHANGED')
              return 'The unit price changed since this settlement was opened. Reject it and record it again.';
            if (r.code === 'UNDERPAID')
              return 'The amount received is below the amount due.';
            return r.error;
          }
          setMessage('Settlement confirmed and codes unlocked');
          await reload();
          return null;
        }}
      >
        {confirming?.paymentMethod === USDT_TRC20_METHOD ? (
          <p className="rounded border bg-muted px-3 py-2 text-sm">
            Check the TXID on a TRON explorer first: the receiving wallet, the
            amount, and the sending wallet. Record USDT 1:1 as USD.
          </p>
        ) : null}
        {confirming?.needsReviewReason === SOURCE_WALLET_MISMATCH ? (
          <p role="alert" className="text-sm text-red-600">
            The declared sending wallet differs from the registered one. Confirm
            only after you have verified who sent this transfer.
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label="Value in THB (optional, for tax)" htmlFor="c-thb">
            <Input
              id="c-thb"
              type="number"
              step="0.01"
              min="0"
              value={valueThb}
              onChange={(e) => setValueThb(e.target.value)}
            />
          </Field>
          <Field label="Amount received (USD)" htmlFor="c-amount">
            <Input
              id="c-amount"
              type="number"
              step="0.01"
              min="0"
              value={received}
              onChange={(e) => setReceived(e.target.value)}
            />
          </Field>
          <Field
            label="Paid at (UTC)"
            htmlFor="c-paid"
            hint={
              paidAt
                ? `UTC, not your computer's time. In Bangkok this is ${ictDateTime(utcInputToIso(paidAt))}.`
                : "UTC, not your computer's time."
            }
          >
            <Input
              id="c-paid"
              type="datetime-local"
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
            />
          </Field>
          <Field label="Currency received" htmlFor="c-cur">
            <Input
              id="c-cur"
              maxLength={3}
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            />
          </Field>
        </div>
      </ActionDialog>

      <ActionDialog
        open={refunding !== null}
        title={`Refund ${refunding?.reference ?? ''}`}
        description="Clause 4.2: refunds are for a verified technical defect, fraud or an admin error. Still-unredeemed codes are revoked. Codes already redeemed block the refund unless it is a technical defect with written evidence."
        submitLabel="Refund"
        destructive
        stepUp
        submitDisabled={refundNotes.trim().length === 0}
        onClose={() => setRefunding(null)}
        onSubmit={async (code) => {
          if (!refunding) return null;
          const r = await withStepUp(
            code,
            `/api/admin/resellers/settlements/${refunding.id}/refund`,
            {
              reason: refundReason,
              refundNotes: refundNotes.trim(),
            }
          );
          if (!r.ok) return r.error;
          setMessage('Settlement refunded');
          await reload();
          return null;
        }}
      >
        <Field label="Reason" htmlFor="rf-reason">
          <select
            id="rf-reason"
            className={selectClass}
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
          >
            <option value="ADMIN_ERROR">Admin error</option>
            <option value="FRAUD">Fraud</option>
            <option value="TECHNICAL_DEFECT">Technical defect</option>
          </select>
        </Field>
        <Field label="Notes / evidence" htmlFor="rf-notes">
          <Textarea
            id="rf-notes"
            value={refundNotes}
            onChange={(e) => setRefundNotes(e.target.value)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={rejecting !== null}
        title={`Reject ${rejecting?.reference ?? ''}`}
        description="The codes are released so a corrected payment can be recorded again."
        submitLabel="Reject"
        destructive
        submitDisabled={rejectReason.trim().length < 3}
        onClose={() => setRejecting(null)}
        onSubmit={async () => {
          if (!rejecting) return null;
          const r = await adminApi(
            `/api/admin/resellers/settlements/${rejecting.id}/reject`,
            { json: { reason: rejectReason.trim() } }
          );
          if (!r.ok) return r.error;
          setMessage('Settlement rejected');
          await reload();
          return null;
        }}
      >
        <Field label="Reason" htmlFor="rj-reason">
          <Textarea
            id="rj-reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
        </Field>
      </ActionDialog>
    </div>
  );
}
