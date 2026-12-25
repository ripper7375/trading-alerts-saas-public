'use client';

/**
 * Admin: buyers' reports of suspect codes (claim on redeem, Stage 1). Read who sold the code and
 * where, then uphold or dismiss. Nothing here suspends a reseller; an upheld report takes back a
 * raised unpaid-code ceiling. Suspend from the reseller's own page if it is needed.
 *
 * @module app/admin/resellers/code-reports/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { CodeReportDto } from '@/lib/reseller/code-reports';

import { adminApi, fmtDateTime } from '../_lib/api';
import { ErrorLine, StatusBadge } from '../_lib/ui';

const API = '/api/admin/resellers/code-reports';

const KIND_LABELS: Record<string, string> = {
  NOT_FOUND: 'Code does not exist',
  CANCELLED: 'Cancelled code',
  USED_BY_ANOTHER: 'Used by another account',
};

export default function CodeReportsPage(): React.ReactElement {
  const [reports, setReports] = useState<CodeReportDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const r = await adminApi<{ reports: CodeReportDto[] }>(API);
    if (r.ok && r.data) setReports(r.data.reports);
    setError(r.ok ? null : r.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (
    id: string,
    decision: 'UPHELD' | 'DISMISSED'
  ): Promise<void> => {
    setBusy(id);
    const r = await adminApi(`${API}/${id}`, {
      method: 'PATCH',
      json: { decision },
    });
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await load();
  };

  return (
    <div className="space-y-4 p-4">
      <div>
        <Link href="/admin/resellers" className="text-sm underline">
          Resellers
        </Link>
        <h1 className="text-2xl font-semibold">Code reports</h1>
        <p className="text-sm text-muted-foreground">
          Buyers who entered a code that raised a warning. A handle inside a
          code that does not exist proves nothing: anyone can type it.
        </p>
      </div>
      <ErrorLine message={error} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Reports</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2">When</th>
                <th className="px-4 py-2">What</th>
                <th className="px-4 py-2">Code</th>
                <th className="px-4 py-2">Sold by</th>
                <th className="px-4 py-2">Buyer</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id} className="border-b last:border-0">
                  <td className="px-4 py-2">{fmtDateTime(report.createdAt)}</td>
                  <td className="px-4 py-2">
                    {KIND_LABELS[report.kind] ?? report.kind}
                    {report.handle ? (
                      <div className="text-xs text-muted-foreground">
                        {report.resellerId ? (
                          <Link
                            className="underline"
                            href={`/admin/resellers/${report.resellerId}`}
                          >
                            @{report.handle}
                          </Link>
                        ) : (
                          `@${report.handle} (typed)`
                        )}
                      </div>
                    ) : null}
                  </td>
                  <td className="break-all px-4 py-2 font-mono text-xs">
                    {report.enteredCode ??
                      (report.codeLast4 ? `...${report.codeLast4}` : '-')}
                  </td>
                  <td className="px-4 py-2">
                    <span className="break-all">{report.sellerContact}</span>
                    <div className="text-xs text-muted-foreground">
                      {report.channel}
                    </div>
                    {report.note ? (
                      <div className="max-w-xs text-xs text-muted-foreground">
                        {report.note}
                      </div>
                    ) : null}
                  </td>
                  <td className="break-all px-4 py-2">
                    {report.reporterEmail ?? '-'}
                  </td>
                  <td className="px-4 py-2">
                    <StatusBadge status={report.status} />
                  </td>
                  <td className="space-x-2 px-4 py-2 text-right">
                    {report.status === 'OPEN' ? (
                      <>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy === report.id}
                          onClick={() => void decide(report.id, 'UPHELD')}
                        >
                          Uphold
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === report.id}
                          onClick={() => void decide(report.id, 'DISMISSED')}
                        >
                          Dismiss
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
              {reports.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No reports.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
