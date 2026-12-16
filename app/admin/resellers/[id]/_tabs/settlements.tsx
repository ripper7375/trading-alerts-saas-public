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

import { adminApi, fmtDateTime, usd, withStepUp } from '../../_lib/api';
import type { CodeDto, ContractDto, SettlementDto } from '../../_lib/types';
import { ActionDialog, Field, StatusBadge, selectClass } from '../../_lib/ui';

interface Props {
  resellerId: string;
  contracts: ContractDto[];
  settlements: SettlementDto[];
  reload: () => Promise<void>;
}

const todayLocal = (): string => new Date().toISOString().slice(0, 16);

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
  const [slip, setSlip] = useState<File | null>(null);
  const [unpaid, setUnpaid] = useState<CodeDto[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // confirm / refund / reject
  const [confirming, setConfirming] = useState<SettlementDto | null>(null);
  const [received, setReceived] = useState('');
  const [paidAt, setPaidAt] = useState(todayLocal());
  const [currency, setCurrency] = useState('USD');
  const [refunding, setRefunding] = useState<SettlementDto | null>(null);
  const [refundReason, setRefundReason] = useState('ADMIN_ERROR');
  const [refundNotes, setRefundNotes] = useState('');
  const [rejecting, setRejecting] = useState<SettlementDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const openCreate = async (): Promise<void> => {
    const first = active[0];
    setContractId(first?.id ?? '');
    setTxRef('');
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
        <CardHeader>
          <CardTitle className="text-base">Settlements</CardTitle>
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
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {settlements.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="px-4 py-2 font-mono">
                    {s.reference}
                    <div className="text-xs text-muted-foreground">
                      {s.paymentMethod} {s.externalTransactionRef ?? ''}
                    </div>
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
                          setPaidAt(todayLocal());
                          setCurrency('USD');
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
              {settlements.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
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
          !contractId || picked.size === 0 || (!slip && !txRef.trim())
        }
        onClose={() => setCreating(false)}
        onSubmit={async () => {
          const form = new FormData();
          form.set('contractId', contractId);
          form.set('paymentMethod', method);
          if (txRef.trim()) form.set('externalTransactionRef', txRef.trim());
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
            </select>
          </Field>
          <Field label="Transaction reference" htmlFor="s-ref">
            <Input
              id="s-ref"
              value={txRef}
              onChange={(e) => setTxRef(e.target.value)}
            />
          </Field>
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
        submitDisabled={!received || !paidAt || currency.length !== 3}
        onClose={() => setConfirming(null)}
        onSubmit={async (code) => {
          if (!confirming) return null;
          const r = await withStepUp(
            code,
            `/api/admin/resellers/settlements/${confirming.id}/confirm`,
            {
              expectedUnitPriceUsd: Number(confirming.unitWholesalePriceUsd),
              amountReceivedUsd: Number(received),
              paidAt: new Date(paidAt).toISOString(),
              receivedCurrency: currency.toUpperCase(),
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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
          <Field label="Paid at (UTC)" htmlFor="c-paid">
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
