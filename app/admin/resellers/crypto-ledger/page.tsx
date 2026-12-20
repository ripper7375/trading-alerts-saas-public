'use client';

/**
 * Admin: Binance TH crypto ledger (Reseller Milestone 6b). Upload the deposit and withdrawal `.xlsx`
 * exports as often as needed; see DavinTrade's money apart from unrelated money; open a matched
 * settlement or bonus claim to complete it (Step-Up stays on that page); export the reconciled CSV.
 *
 * @module app/admin/resellers/crypto-ledger/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type {
  LedgerEntryView,
  LedgerImportResult,
  LedgerList,
  LedgerTotals,
  MatchStatus,
} from '@/lib/reseller/crypto-ledger';

import { adminApi, ictDateTime } from '../_lib/api';
import { ErrorLine, StatusBadge, selectClass } from '../_lib/ui';

const API = '/api/admin/resellers/crypto-ledger';

const MATCH_LABELS: Record<MatchStatus, string> = {
  MATCHED_SETTLEMENT: 'Matched settlement',
  MATCHED_BONUS: 'Matched bonus',
  NEEDS_REVIEW: 'Needs review',
  UNMATCHED_PERSONAL: 'Unmatched (personal)',
};

const money = (value: string): string =>
  Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

const shorten = (value: string): string =>
  value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;

function TotalCard({
  title,
  data,
}: {
  title: string;
  data: LedgerTotals['personal'];
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {(['deposit', 'withdrawal'] as const).map((direction) => {
          const total = data[direction];
          return (
            <div key={direction}>
              <div className="text-xs text-muted-foreground">
                {direction === 'deposit' ? 'Money in' : 'Money out'} ·{' '}
                {plural(total.count, 'row')}
              </div>
              <div className="text-xl font-semibold">
                {money(total.thb)} THB
              </div>
              <div className="text-xs text-muted-foreground">
                {money(total.usd)} USDT
                {total.withoutThb > 0
                  ? ` · ${plural(total.withoutThb, 'row')} without a THB value`
                  : ''}
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function uploadSummary(result: LedgerImportResult): string {
  const { matching } = result;
  return [
    `${result.direction === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'} file imported: ${plural(
      result.inserted,
      'new row'
    )}, ${result.alreadyStored} already stored.`,
    result.skippedRows > 0
      ? `${plural(result.skippedRows, 'row')} without a 64-character TXID not imported.`
      : '',
    `Newly matched: ${plural(matching.matchedSettlement, 'settlement')}, ${plural(
      matching.matchedBonus,
      'bonus payout'
    )}; ${matching.needsReview} flagged for review.`,
  ]
    .filter(Boolean)
    .join(' ');
}

function UploadCard({
  onImported,
}: {
  onImported: () => Promise<void>;
}): React.ReactElement {
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LedgerImportResult | null>(null);
  // a new key empties the file inputs after a successful upload
  const [round, setRound] = useState(0);

  const upload = async (direction: 'DEPOSIT' | 'WITHDRAWAL') => {
    const file = files[direction];
    if (!file) return;
    const form = new FormData();
    form.set('direction', direction);
    form.set('file', file);
    setBusy(true);
    setError(null);
    setResult(null);
    const response = await adminApi<LedgerImportResult>(`${API}/import`, {
      form,
    });
    setBusy(false);
    if (!response.ok || !response.data) {
      setError(response.error);
      return;
    }
    setResult(response.data);
    setFiles({});
    setRound((r) => r + 1);
    await onImported();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Upload Binance TH exports</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Upload the .xlsx file as Binance TH exported it. Overlapping periods
          are safe: a transaction is stored once. Each upload also re-checks
          earlier unmatched and flagged rows.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {(
            [
              ['DEPOSIT', 'Deposit', 'deposit'],
              ['WITHDRAWAL', 'Withdrawal', 'withdrawal'],
            ] as const
          ).map(([direction, label, lower]) => (
            <div key={`${direction}-${round}`} className="space-y-2">
              <label
                htmlFor={`ledger-${lower}`}
                className="block text-sm font-medium"
              >
                {label} .xlsx
              </label>
              <Input
                id={`ledger-${lower}`}
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  setFiles((f) => ({ ...f, [direction]: file }));
                }}
              />
              <Button
                disabled={busy || !files[direction]}
                onClick={() => void upload(direction)}
              >
                Upload {lower} file
              </Button>
            </div>
          ))}
        </div>
        <ErrorLine message={error} />
        {result ? (
          <div role="status" className="rounded border p-3 text-sm">
            <p>{uploadSummary(result)}</p>
            {result.conflictingTxids.length > 0 ? (
              <p className="mt-2 break-all text-amber-700 dark:text-amber-400">
                Check these TXIDs: the file disagrees with the first stored
                figures, which were kept. {result.conflictingTxids.join(', ')}
              </p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function MatchCell({ entry }: { entry: LedgerEntryView }): React.ReactElement {
  const { match } = entry;
  return (
    <div className="space-y-1">
      <StatusBadge status={entry.matchStatus} />
      {match?.settlement ? (
        <div>
          <Link
            className="text-primary underline"
            href={`/admin/resellers/${match.resellerId}?tab=settlements`}
          >
            {match.partnerHandle} · Settlement {match.settlement.reference} (
            {match.settlement.status.replace(/_/g, ' ')})
          </Link>
        </div>
      ) : null}
      {match?.bonusClaim ? (
        <div>
          <Link
            className="text-primary underline"
            href={`/admin/resellers/${match.resellerId}?tab=bonuses`}
          >
            {match.partnerHandle} · Bonus claim ({match.bonusClaim.status})
          </Link>
        </div>
      ) : null}
      {entry.matchNote ? (
        <div className="text-xs text-muted-foreground">{entry.matchNote}</div>
      ) : null}
    </div>
  );
}

export default function CryptoLedgerPage(): React.ReactElement {
  const [data, setData] = useState<LedgerList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [direction, setDirection] = useState('');
  const [matchStatus, setMatchStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const filters = new URLSearchParams();
  if (direction) filters.set('direction', direction);
  if (matchStatus) filters.set('matchStatus', matchStatus);
  if (from) filters.set('from', from);
  if (to) filters.set('to', to);
  const filterQuery = filters.toString();

  const load = useCallback(async () => {
    const params = new URLSearchParams(filterQuery);
    params.set('page', String(page));
    const result = await adminApi<LedgerList>(`${API}?${params}`);
    if (result.ok && result.data) {
      setData(result.data);
      setError(null);
    } else {
      setError(result.error);
    }
  }, [filterQuery, page]);

  useEffect(() => {
    void load();
  }, [load]);

  /** A filter change starts again at the first page. */
  const filterBy =
    (set: (value: string) => void) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      set(event.target.value);
      setPage(1);
    };

  const csvQuery = new URLSearchParams(filterQuery);
  csvQuery.set('format', 'csv');

  return (
    <div className="space-y-6 p-6">
      <div>
        <Link
          href="/admin/resellers"
          className="text-sm text-primary underline"
        >
          Back to resellers
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Crypto ledger</h1>
        <p className="text-sm text-muted-foreground">
          Binance TH deposits and withdrawals, matched by TXID against reseller
          USDT settlements and View Bonus payouts. A match confirms and pays
          nothing.
        </p>
      </div>

      <UploadCard onImported={load} />

      <ErrorLine message={error} />

      {data ? (
        <div className="grid gap-3 md:grid-cols-3">
          <TotalCard
            title="DavinTrade Matched THB"
            data={data.totals.davintrade}
          />
          <TotalCard
            title="Personal Unmatched THB"
            data={data.totals.personal}
          />
          <TotalCard title="Needs Review" data={data.totals.needsReview} />
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">Direction</span>
          <select
            className={selectClass}
            value={direction}
            onChange={filterBy(setDirection)}
          >
            <option value="">All</option>
            <option value="DEPOSIT">Deposits</option>
            <option value="WITHDRAWAL">Withdrawals</option>
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">Match</span>
          <select
            className={selectClass}
            value={matchStatus}
            onChange={filterBy(setMatchStatus)}
          >
            <option value="">All</option>
            {Object.entries(MATCH_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">
            From (UTC+7)
          </span>
          <Input type="date" value={from} onChange={filterBy(setFrom)} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">
            To (inclusive)
          </span>
          <Input type="date" value={to} onChange={filterBy(setTo)} />
        </label>
        <Button variant="outline" asChild>
          <a href={`${API}?${csvQuery}`} download>
            Export Reconciled CSV
          </a>
        </Button>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div
            role="region"
            aria-label="Ledger entries"
            tabIndex={0}
            className="overflow-x-auto"
          >
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  {[
                    'Date (UTC+7)',
                    'Type',
                    'Amount',
                    'Value (THB)',
                    'TXID',
                    'Counterparty',
                    'Binance status',
                    'Match',
                  ].map((heading) => (
                    <th key={heading} scope="col" className="py-2 pr-3">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data?.entries.map((entry) => {
                  // who paid us, or where the money went
                  const counterparty =
                    entry.direction === 'DEPOSIT'
                      ? entry.sourceAddress
                      : entry.address;
                  return (
                    <tr key={entry.id} className="border-b align-top">
                      <td className="whitespace-nowrap py-2 pr-3">
                        {ictDateTime(entry.txDate)}
                      </td>
                      <td className="py-2 pr-3">
                        {entry.direction === 'DEPOSIT' ? 'In' : 'Out'}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right">
                        {entry.amount} {entry.coin}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right">
                        {entry.valueThb === null ? '-' : money(entry.valueThb)}
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">
                        <span title={entry.txid}>{shorten(entry.txid)}</span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">
                        {counterparty ? (
                          <span title={counterparty}>
                            {shorten(counterparty)}
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="py-2 pr-3">{entry.status}</td>
                      <td className="py-2">
                        <MatchCell entry={entry} />
                      </td>
                    </tr>
                  );
                })}
                {data && data.entries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-6 text-center text-muted-foreground"
                    >
                      No rows. Upload an export, or widen the filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          {data && data.pagination.pages > 1 ? (
            <div className="mt-3 flex items-center gap-3 text-sm">
              <Button
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span>
                Page {data.pagination.page} of {data.pagination.pages} (
                {data.pagination.total} rows)
              </span>
              <Button
                variant="outline"
                disabled={page >= data.pagination.pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
