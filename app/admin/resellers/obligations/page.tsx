'use client';

/**
 * Admin: what each reseller owes DavinTrade for accepted appeals, what has been paid, and the cases
 * still open against them. Marking a debt paid records it; no money moves here. A debt recorded by
 * mistake can be cancelled. A reseller with an unpaid debt gets no new code batch.
 *
 * @module app/admin/resellers/obligations/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ResellerObligationDto } from '@/lib/reseller/obligation-ops';

import { adminApi, fmtDateTime, usd } from '../_lib/api';
import { ErrorLine, StatusBadge } from '../_lib/ui';

const API = '/api/admin/resellers/obligations';

export default function ObligationsPage(): React.ReactElement {
  const [resellers, setResellers] = useState<ResellerObligationDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const r = await adminApi<{ resellers: ResellerObligationDto[] }>(API);
    if (r.ok && r.data) setResellers(r.data.resellers);
    setError(r.ok ? null : r.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (
    caseId: string,
    action: 'debt-settled' | 'debt-waived'
  ): Promise<void> => {
    setBusy(caseId);
    const r = await adminApi(
      `/api/admin/resellers/problem-cases/${caseId}/${action}`,
      { method: 'POST' }
    );
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await load();
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Reseller obligations</h1>
        <p className="text-sm text-muted-foreground">
          What resellers owe DavinTrade for appeals you accepted. A reseller
          with an unpaid debt gets no new code batch.{' '}
          <Link className="underline" href="/admin/resellers/problem-cases">
            Problem cases
          </Link>
        </p>
      </div>
      <ErrorLine message={error} />
      {resellers.map((reseller) => (
        <Card key={reseller.resellerId}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3 text-lg">
              <Link
                className="underline"
                href={`/admin/resellers/${reseller.resellerId}`}
              >
                @{reseller.partnerHandle}
              </Link>
              <span className="text-sm font-normal text-muted-foreground">
                {reseller.fullName}
              </span>
              <StatusBadge status={reseller.status} />
              <span className="ml-auto text-sm font-normal">
                Outstanding{' '}
                <strong
                  className={reseller.unpaidCount > 0 ? 'text-red-600' : ''}
                >
                  {usd(reseller.outstandingUsd)}
                </strong>{' '}
                · Paid {usd(reseller.settledUsd)} ·{' '}
                <span>{`${reseller.openCaseCount} open cases`}</span>
              </span>
            </CardTitle>
          </CardHeader>
          {reseller.debts.length > 0 ? (
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2">Decided</th>
                    <th className="px-4 py-2">Code ending</th>
                    <th className="px-4 py-2">Amount</th>
                    <th className="px-4 py-2">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {reseller.debts.map((debt) => (
                    <tr key={debt.caseId} className="border-t border-border">
                      <td className="px-4 py-2">
                        {fmtDateTime(debt.decidedAt)}
                      </td>
                      <td className="px-4 py-2 font-mono text-xs">
                        {debt.codeLast4 ? `...${debt.codeLast4}` : '-'}
                      </td>
                      <td className="px-4 py-2">{usd(debt.amountUsd)}</td>
                      <td className="px-4 py-2">
                        {debt.settledAt ? (
                          fmtDateTime(debt.settledAt)
                        ) : (
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy === debt.caseId}
                              onClick={() =>
                                void act(debt.caseId, 'debt-settled')
                              }
                            >
                              Mark paid
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy === debt.caseId}
                              onClick={() =>
                                void act(debt.caseId, 'debt-waived')
                              }
                            >
                              Cancel debt
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          ) : null}
        </Card>
      ))}
      {resellers.length === 0 && !error ? (
        <p className="text-sm text-muted-foreground">
          No reseller owes anything and no case is open.
        </p>
      ) : null}
    </div>
  );
}
