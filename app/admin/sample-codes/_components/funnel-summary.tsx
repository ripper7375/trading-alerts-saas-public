'use client';

/**
 * The free sample funnel (M5): redemption and paid conversion, grouped by holder, campaign or
 * batch. "Same reseller" counts a redeemer who later redeemed a PRO pass of the reseller who gave
 * the sample, within 7 / 14 / 30 days.
 */

import React, { useState } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  ConversionWindows,
  SampleFunnelMetrics,
  SampleFunnelSummaryDto,
} from '@/lib/sample-code/reporting';

import { selectClass } from '../../resellers/_lib/ui';

type Grouping = 'holder' | 'campaign' | 'batch';

const windows = (value: ConversionWindows | null): string =>
  value ? `${value.d7} / ${value.d14} / ${value.d30}` : '-';

function rowsOf(
  data: SampleFunnelSummaryDto,
  grouping: Grouping
): Array<SampleFunnelMetrics & { key: string; label: string }> {
  if (grouping === 'campaign') {
    return data.byCampaign.map((row) => ({
      ...row,
      key: row.campaign ?? '',
      label: row.campaign ?? 'No campaign',
    }));
  }
  if (grouping === 'batch') {
    return data.byBatch.map((row) => ({
      ...row,
      key: row.batchId,
      label: row.batchNumber,
    }));
  }
  return data.byHolder.map((row, index) => ({
    ...row,
    key: row.holderResellerId ?? `admin-${index}`,
    label: row.holderLabel,
  }));
}

export function FunnelSummary({
  data,
}: {
  data: SampleFunnelSummaryDto;
}): React.ReactElement {
  const [grouping, setGrouping] = useState<Grouping>('holder');
  const { totals } = data;
  const cards = [
    ['funnel-rate', 'Redemption rate', `${totals.redemptionRatePct}%`],
    ['funnel-d7', 'Paid within 7 days', totals.converted.d7],
    ['funnel-d14', 'Paid within 14 days', totals.converted.d14],
    ['funnel-d30', 'Paid within 30 days', totals.converted.d30],
    [
      'funnel-same-reseller',
      'Same reseller, 30 days',
      totals.convertedSameReseller?.d30 ?? '-',
    ],
  ] as const;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Funnel</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {cards.map(([testId, label, value]) => (
            <div key={testId} className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-xl font-bold" data-testid={testId}>
                {value}
              </p>
            </div>
          ))}
        </div>
        <select
          aria-label="Group the funnel by"
          className={`${selectClass} max-w-[12rem]`}
          value={grouping}
          onChange={(e) => setGrouping(e.target.value as Grouping)}
        >
          <option value="holder">By holder</option>
          <option value="campaign">By campaign</option>
          <option value="batch">By batch</option>
        </select>
        <div className="max-h-96 overflow-auto">
          <table
            className="w-full text-sm"
            aria-label={`Funnel by ${grouping}`}
          >
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 capitalize">{grouping}</th>
                <th className="px-3 py-2">Issued</th>
                <th className="px-3 py-2">Available</th>
                <th className="px-3 py-2">Handed out</th>
                <th className="px-3 py-2">Redeemed</th>
                <th className="px-3 py-2">Rate</th>
                <th className="px-3 py-2">Expired</th>
                <th className="px-3 py-2">Revoked</th>
                <th className="px-3 py-2">Paid 7 / 14 / 30 d</th>
                <th className="px-3 py-2">Same reseller 7 / 14 / 30 d</th>
              </tr>
            </thead>
            <tbody>
              {rowsOf(data, grouping).map((row) => (
                <tr key={row.key} className="border-b last:border-0">
                  <td className="px-3 py-2">{row.label}</td>
                  <td className="px-3 py-2">{row.issued}</td>
                  <td className="px-3 py-2">{row.available}</td>
                  <td className="px-3 py-2">{row.handedOut}</td>
                  <td className="px-3 py-2">{row.redeemed}</td>
                  <td className="px-3 py-2">{row.redemptionRatePct}%</td>
                  <td className="px-3 py-2">{row.expired}</td>
                  <td className="px-3 py-2">{row.revoked}</td>
                  <td className="px-3 py-2">{windows(row.converted)}</td>
                  <td className="px-3 py-2">
                    {windows(row.convertedSameReseller)}
                  </td>
                </tr>
              ))}
              {data.byBatch.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-3 py-4 text-center text-muted-foreground"
                  >
                    Nothing issued yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
