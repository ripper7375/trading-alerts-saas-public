'use client';

/**
 * Admin: remittance orders (Milestone 4c). The default view is what waits for a person:
 * disputed orders, late proofs and high-risk proofs.
 *
 * @module app/admin/remittance/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { ErrorLine, StatusBadge } from '@/app/admin/resellers/_lib/ui';
import { Button } from '@/components/ui/button';

import { adminApi, fmtDateTime, REMIT_API } from './_lib/api';
import { ProofFlags, type ProofFacts } from './_lib/ui';

interface Row {
  reference: string;
  status: string;
  reserveState: string;
  countryCode: string;
  currency: string;
  localAmount: string;
  createdAt: string;
  customerEmail: string | null;
  agent: { agentHandle: string };
  proof: ProofFacts | null;
}

const VIEWS = [
  ['attention', 'Needs a decision'],
  ['open', 'All open'],
  ['all', 'History'],
] as const;

export default function RemittanceOrdersPage(): React.ReactElement {
  const [view, setView] = useState<string>('attention');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRows(null);
    setError(null);
    const answer = await adminApi<{ orders: Row[] }>(
      `${REMIT_API}/orders?view=${view}`
    );
    if (answer.ok) setRows(answer.data?.orders ?? []);
    else setError(answer.error);
  }, [view]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-4 text-xl font-semibold">Orders</h2>
        {VIEWS.map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={view === key ? 'default' : 'outline'}
            onClick={() => setView(key)}
          >
            {label}
          </Button>
        ))}
      </div>
      <ErrorLine message={error} />
      {rows === null && !error ? <p>Loading...</p> : null}
      {rows?.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing here.</p>
      ) : null}
      {rows && rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="p-2">Order</th>
                <th className="p-2">Status</th>
                <th className="p-2">Flags</th>
                <th className="p-2">Amount</th>
                <th className="p-2">Agent</th>
                <th className="p-2">Customer</th>
                <th className="p-2">Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.reference} className="border-b border-border">
                  <td className="p-2">
                    <Link
                      className="font-medium underline"
                      href={`/admin/remittance/orders/${row.reference}`}
                    >
                      {row.reference}
                    </Link>
                  </td>
                  <td className="p-2">
                    <StatusBadge status={row.status} />{' '}
                    <span className="text-xs text-muted-foreground">
                      {row.reserveState}
                    </span>
                  </td>
                  <td className="p-2">
                    <ProofFlags proof={row.proof} />
                  </td>
                  <td className="p-2">
                    {row.localAmount} {row.currency}
                  </td>
                  <td className="p-2">{row.agent.agentHandle}</td>
                  <td className="p-2">{row.customerEmail ?? '-'}</td>
                  <td className="p-2">{fmtDateTime(row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
