'use client';

/**
 * Admin: Reseller program report (Reseller Milestone 4). Program financials (wholesale cash vs View
 * Bonus payouts = net contribution), the code conversion funnel and the SLA watchlists. Read-only;
 * every figure comes from `/api/admin/resellers/reports/summary`.
 *
 * @module app/admin/resellers/reports/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ictDateOf } from '@/lib/reseller/cutoff';

import { adminApi, fmtBatch, fmtDate, fmtDateTime, usd } from '../_lib/api';

interface Financials {
  wholesaleCashUsd: string;
  refundedUsd: string;
  viewBonusPaidUsd: string;
  netContributionUsd: string;
  viewBonusApprovedUnpaidUsd: string;
}

interface Report {
  generatedAt: string;
  activationQueue?: Array<{
    settlementId: string;
    resellerId: string;
    partnerHandle: string;
    reference: string;
    paymentMethod: string;
    externalTransactionRef: string | null;
    codeCount: number;
    totalUsd: string;
    cutoffBatchDate: string;
    due: boolean;
    sourceWalletMismatch: boolean;
    waitingBuyers?: number;
  }>;
  raisedBelowRating?: Array<{
    resellerId: string;
    partnerHandle: string;
    raisedUnpaidCap: number;
    ratingAverage: number;
    ratingCount: number;
  }>;
  claimedUnpaid?: Array<{
    codeId: string;
    resellerId: string;
    partnerHandle: string;
    sequenceLabel: string;
    claimedAt: string;
  }>;
  financials: { allTime: Financials; monthToDate: Financials };
  funnel: {
    counts: Record<string, number>;
    total: number;
    fundedPct: number;
    redeemedPct: number;
  };
  watchlists: {
    remittance: Array<{
      codeId: string;
      resellerId: string;
      partnerHandle: string;
      sequenceLabel: string;
      soldReportedAt: string;
      slaHours: number;
      deadlineAt: string;
      overdueHours: number;
    }>;
    bonusPayouts: Array<{
      claimId: string;
      resellerId: string;
      partnerHandle: string;
      calculatedBonusUsd: string | null;
      payoutDueAt: string;
      overdue: boolean;
    }>;
    bonusReviewQueue: { submitted: number; underReview: number };
    contractsExpiring: Array<{
      contractId: string;
      contractNumber: string;
      resellerId: string;
      partnerHandle: string;
      endDate: string;
      daysLeft: number;
    }>;
    adCodesExpiring: Array<{
      videoId: string;
      resellerId: string;
      partnerHandle: string;
      title: string;
      kind: 'SPARK' | 'META_PARTNERSHIP';
      expiresAt: string;
    }>;
  };
}

const FUNNEL_ORDER = [
  ['PENDING_PAYMENT', 'Waiting for payment'],
  ['ACTIVE', 'Paid, ready to sell'],
  ['REDEEMED', 'Redeemed by a user'],
  ['REVOKED', 'Revoked'],
  ['EXPIRED', 'Expired'],
] as const;

function Money({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold">{usd(value)}</div>
    </div>
  );
}

function FinancialsCard({
  title,
  data,
}: {
  title: string;
  data: Financials;
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Money label="Wholesale cash received" value={data.wholesaleCashUsd} />
        <Money label="View Bonus paid" value={data.viewBonusPaidUsd} />
        <Money
          label="Net program contribution"
          value={data.netContributionUsd}
        />
        <Money
          label="Bonus approved, not yet paid"
          value={data.viewBonusApprovedUnpaidUsd}
        />
        <Money label="Refunded (not in cash)" value={data.refundedUsd} />
      </CardContent>
    </Card>
  );
}

function Watchlist({
  title,
  empty,
  head,
  rows,
}: {
  title: string;
  empty: string;
  head: string[];
  rows: React.ReactNode[][];
}): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr>
              {head.map((h) => (
                <th key={h} className="px-4 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((cells, i) => (
              <tr key={i} className="border-b last:border-0">
                {cells.map((cell, j) => (
                  <td key={j} className="px-4 py-2">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={head.length}
                  className="px-4 py-4 text-center text-muted-foreground"
                >
                  {empty}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

const EXPORT_PATH = '/api/admin/resellers/reports/export';

/** Today in Bangkok, the day the export range is counted in. */
const today = (): string => ictDateOf(new Date());

function ExportCard(): React.ReactElement {
  const [from, setFrom] = useState(() => `${today().slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const valid = from !== '' && to !== '' && from <= to;
  const href = (type: 'sales' | 'bonuses'): string =>
    `${EXPORT_PATH}?${new URLSearchParams({ format: 'csv', type, from, to })}`;
  const buttons = [
    ['sales', 'Export Sales CSV'],
    ['bonuses', 'Export Bonus Payouts CSV'],
  ] as const;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Sales and tax export</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">
            Paid from (Bangkok day)
          </span>
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block text-xs text-muted-foreground">
            Paid to (inclusive)
          </span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {buttons.map(([type, label]) =>
          valid ? (
            <Button key={type} variant="outline" asChild>
              <a href={href(type)} download>
                {label}
              </a>
            </Button>
          ) : (
            <Button key={type} variant="outline" disabled>
              {label}
            </Button>
          )
        )}
      </CardContent>
    </Card>
  );
}

const handleLink = (id: string, handle: string): React.ReactElement => (
  <Link
    href={`/admin/resellers/${id}`}
    className="font-mono text-primary underline-offset-4 hover:underline"
  >
    {handle}
  </Link>
);

export default function AdminResellerReportsPage(): React.ReactElement {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await adminApi<Report>('/api/admin/resellers/reports/summary');
    if (r.ok && r.data) {
      setReport(r.data);
      setError(null);
    } else setError(r.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="space-y-3 p-6">
        <Link
          href="/admin/resellers"
          className="text-sm text-primary underline"
        >
          Back to resellers
        </Link>
        <p role="alert" className="text-red-600">
          {error}
        </p>
      </div>
    );
  }
  if (!report)
    return <div className="p-6 text-muted-foreground">Loading...</div>;

  const w = report.watchlists;
  return (
    <div className="space-y-6 p-6">
      <div>
        <Link
          href="/admin/resellers"
          className="text-sm text-primary underline"
        >
          Back to resellers
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Reseller program report</h1>
        <p className="text-sm text-muted-foreground">
          Generated {fmtDateTime(report.generatedAt)}. Wholesale cash counts
          settlements confirmed as received; a refunded settlement is shown on
          its own line.
        </p>
      </div>

      <Watchlist
        title="10:00 ICT Activation Queue"
        empty="Nothing is waiting for verification."
        head={[
          'Batch',
          'Reseller',
          'Payment',
          'Transaction',
          'Codes',
          'Buyers waiting',
          'Due (USD)',
          'State',
        ]}
        rows={(report.activationQueue ?? []).map((q) => [
          fmtBatch(q.cutoffBatchDate),
          handleLink(q.resellerId, q.partnerHandle),
          `${q.reference} ${q.paymentMethod}`,
          <span key="t" className="break-all font-mono text-xs">
            {q.externalTransactionRef ?? '-'}
          </span>,
          q.codeCount,
          q.waitingBuyers ?? 0,
          usd(q.totalUsd),
          `${q.due ? 'Check now' : 'Upcoming'}${
            q.sourceWalletMismatch ? ' · wallet mismatch' : ''
          }`,
        ])}
      />

      <Watchlist
        title="Buyers waiting on unpaid codes"
        empty="Nobody is waiting on an unpaid code."
        head={['Reseller', 'Code', 'Waiting since']}
        rows={(report.claimedUnpaid ?? []).map((c) => [
          handleLink(c.resellerId, c.partnerHandle),
          <span key="c" className="font-mono">
            {c.sequenceLabel}
          </span>,
          fmtDateTime(c.claimedAt),
        ])}
      />

      {report.raisedBelowRating?.length ? (
        <Watchlist
          title="Raised ceiling, rating below the minimum"
          empty=""
          head={['Reseller', 'Raised to', 'Rating', 'Reviews']}
          rows={report.raisedBelowRating.map((r) => [
            handleLink(r.resellerId, r.partnerHandle),
            r.raisedUnpaidCap,
            r.ratingAverage,
            r.ratingCount,
          ])}
        />
      ) : null}

      <ExportCard />

      <FinancialsCard
        title="This month (UTC)"
        data={report.financials.monthToDate}
      />
      <FinancialsCard title="All time" data={report.financials.allTime} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Code conversion funnel</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {FUNNEL_ORDER.map(([key, label]) => (
              <div key={key} className="rounded border p-3">
                <div className="text-xs text-muted-foreground">{label}</div>
                <div className="text-xl font-semibold">
                  {report.funnel.counts[key] ?? 0}
                </div>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {report.funnel.total} codes in total · {report.funnel.fundedPct}%
            paid for · {report.funnel.redeemedPct}% of the paid codes redeemed
          </p>
        </CardContent>
      </Card>

      <Watchlist
        title="Remittance SLA: unpaid codes past the deadline"
        empty="Nothing overdue."
        head={['Reseller', 'Code', 'Reported sold', 'SLA', 'Overdue']}
        rows={w.remittance.map((r) => [
          handleLink(r.resellerId, r.partnerHandle),
          <span key="c" className="font-mono">
            {r.sequenceLabel}
          </span>,
          fmtDateTime(r.soldReportedAt),
          `${r.slaHours} h`,
          `${r.overdueHours} h`,
        ])}
      />

      <Watchlist
        title={`Bonus payout SLA (${w.bonusReviewQueue.submitted} claims waiting, ${w.bonusReviewQueue.underReview} in review)`}
        empty="No approved bonus is due soon."
        head={['Reseller', 'Bonus', 'Due', 'State']}
        rows={w.bonusPayouts.map((b) => [
          handleLink(b.resellerId, b.partnerHandle),
          usd(b.calculatedBonusUsd),
          fmtDate(b.payoutDueAt),
          b.overdue ? 'Overdue' : 'Due within 2 business days',
        ])}
      />

      <Watchlist
        title="Contracts ending within 7 days"
        empty="None."
        head={['Reseller', 'Contract', 'Ends', 'Days left']}
        rows={w.contractsExpiring.map((c) => [
          handleLink(c.resellerId, c.partnerHandle),
          c.contractNumber,
          fmtDate(c.endDate),
          c.daysLeft,
        ])}
      />

      <Watchlist
        title="Spark / Partnership Ads codes expiring within 7 days"
        empty="None."
        head={['Reseller', 'Video', 'Code', 'Expires']}
        rows={w.adCodesExpiring.map((a) => [
          handleLink(a.resellerId, a.partnerHandle),
          a.title,
          a.kind === 'SPARK' ? 'Spark Ads' : 'Partnership Ads',
          fmtDateTime(a.expiresAt),
        ])}
      />
    </div>
  );
}
