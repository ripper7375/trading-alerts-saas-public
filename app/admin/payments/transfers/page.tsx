'use client';

/**
 * Admin: review Thai bank transfers (WP-B3). Match the slip against the
 * expected amount and payee, then approve (bank reference, amount received,
 * transfer time), reject (reason), or record a refund made by hand. The server
 * enforces every rule; this page only sends what was typed and shows the answer.
 *
 * Admin pages are English only (i18n policy).
 */

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';

interface Row {
  id: string;
  reference: string;
  email: string | null;
  planType: string;
  status: string;
  amountThb: number;
  amountReceivedThb: number | null;
  payeeNameShown: string;
  hasSlip: boolean;
  submittedAt: string | null;
  bankReference: string | null;
}

const FILTERS = [
  'PENDING_REVIEW',
  'EXPIRED',
  'APPROVED',
  'REJECTED',
  'REFUNDED',
  'AWAITING_SLIP',
] as const;

const thb = (value: number) => `${value.toLocaleString('en-US')} THB`;

function TransferRow({
  row,
  act,
}: {
  row: Row;
  act: (id: string, action: string, body: unknown) => Promise<void>;
}): React.ReactElement {
  const [bankReference, setBankReference] = useState('');
  const [amount, setAmount] = useState(String(row.amountThb));
  const [at, setAt] = useState('');
  const [reason, setReason] = useState('');
  const open = row.status === 'PENDING_REVIEW' || row.status === 'EXPIRED';
  const field = 'rounded border border-border bg-background px-2 py-1';

  return (
    <li className="space-y-3 rounded-lg border border-border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono font-semibold">{row.reference}</span>
        <span>{row.status}</span>
        <span>{row.planType}</span>
        <span>{thb(row.amountThb)}</span>
        <span>to {row.payeeNameShown}</span>
        <span className="text-muted-foreground">{row.email}</span>
        {row.hasSlip && (
          <a
            className="underline"
            href={`/api/admin/transfers/${row.id}/slip`}
            target="_blank"
            rel="noreferrer"
          >
            View slip
          </a>
        )}
      </div>

      {row.bankReference && (
        <p>
          Bank reference {row.bankReference}
          {row.amountReceivedThb !== null &&
            `, received ${thb(row.amountReceivedThb)}`}
        </p>
      )}

      {open && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col">
            Bank reference
            <input
              className={field}
              value={bankReference}
              onChange={(e) => setBankReference(e.target.value)}
            />
          </label>
          <label className="flex flex-col">
            Amount received (THB)
            <input
              className={field}
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="flex flex-col">
            Transferred at
            <input
              className={field}
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
            />
          </label>
          <Button
            disabled={!bankReference || !at}
            onClick={() =>
              void act(row.id, 'approve', {
                bankReference,
                amountReceivedThb: Number(amount),
                transferredAt: new Date(at).toISOString(),
              })
            }
          >
            Approve
          </Button>
          <label className="flex flex-col">
            Reason for rejecting
            <input
              className={field}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <Button
            variant="outline"
            disabled={!reason}
            onClick={() => void act(row.id, 'reject', { reason })}
          >
            Reject
          </Button>
        </div>
      )}

      {row.status === 'APPROVED' && (
        <Button
          variant="outline"
          onClick={() => {
            if (
              window.confirm(
                `Record a refund of ${row.reference}? Send the money back by hand first: this takes back the months it bought.`
              )
            ) {
              void act(row.id, 'refund', {});
            }
          }}
        >
          Record refund
        </Button>
      )}
    </li>
  );
}

export default function AdminTransfersPage(): React.ReactElement {
  const [status, setStatus] = useState<string>('PENDING_REVIEW');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const response = await fetch(`/api/admin/transfers?status=${status}`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { transfers: Row[] };
      setRows(body.transfers);
    } catch {
      setError('Could not load the transfers');
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (
    id: string,
    action: string,
    body: unknown
  ): Promise<void> => {
    setError(null);
    setNotice(null);
    const response = await fetch(`/api/admin/transfers/${id}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = (await response.json().catch(() => ({}))) as {
      code?: string;
      differenceThb?: number;
      accessEnded?: boolean;
      bonusMonths?: number;
    };
    if (!response.ok) {
      setError(result.code ?? `Request failed (${response.status})`);
      return;
    }
    if (action === 'approve') {
      setNotice(
        `Approved. Bonus months: ${result.bonusMonths ?? 0}.` +
          (result.differenceThb
            ? ` Overpaid by ${thb(result.differenceThb)}: send it back by hand.`
            : '')
      );
    } else if (action === 'refund') {
      setNotice(
        result.accessEnded
          ? 'Refunded. Access ended.'
          : 'Refunded. Remaining time kept.'
      );
    } else {
      setNotice('Rejected.');
    }
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Bank Transfers</h1>
        <a className="underline" href="/api/admin/transfers/export">
          Export CSV
        </a>
      </div>
      <label className="flex w-fit flex-col text-sm">
        Show
        <select
          className="rounded border border-border bg-background px-2 py-1"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {FILTERS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {rows.length === 0 ? (
        <p className="text-muted-foreground">No transfers.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <TransferRow key={row.id} row={row} act={act} />
          ))}
        </ul>
      )}
    </div>
  );
}
