'use client';

/**
 * `/admin/resellers/applications` (Milestone 6c): the review queue. Masked data only; the admin
 * layout gates the page and every call goes to `/api/admin/resellers/applications`.
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { APPLICATION_STATUSES } from '@/lib/reseller/application-constants';
import { VALIDATION_TIERS } from '@/lib/reseller/application-scoring';
import type { ApplicationSummary } from '@/lib/reseller/application-admin-ops';

import { adminApi, fmtDate } from '../_lib/api';
import { ErrorLine, StatusBadge, selectClass } from '../_lib/ui';

interface ListResponse {
  applications: ApplicationSummary[];
  total: number;
  page: number;
  pageSize: number;
}

const HEADINGS = [
  'Sent',
  'E-mail',
  'Chat app',
  'Country',
  'Score',
  'Tier',
  'Gates',
  'Flags',
  'Phone verified',
  'Bill date',
  'Status',
];

export default function ResellerApplicationsPage(): React.ReactElement {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [tier, setTier] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page) });
    if (status) params.set('status', status);
    if (tier) params.set('validationTier', tier);
    const result = await adminApi<ListResponse>(
      `/api/admin/resellers/applications?${params.toString()}`
    );
    setError(result.error);
    if (result.data) setData(result.data);
  }, [page, status, tier]);

  useEffect(() => {
    void load();
  }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Reseller applications</h1>
        <Link href="/admin/resellers" className="text-sm underline">
          Back to resellers
        </Link>
      </div>

      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Status"
          className={`${selectClass} w-auto`}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {APPLICATION_STATUSES.map((value) => (
            <option key={value} value={value}>
              {value.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
        <select
          aria-label="Tier"
          className={`${selectClass} w-auto`}
          value={tier}
          onChange={(e) => {
            setTier(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All tiers</option>
          {VALIDATION_TIERS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </div>

      <ErrorLine message={error} />

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left">
            <tr>
              {HEADINGS.map((heading) => (
                <th key={heading} className="px-3 py-2 font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data?.applications.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-3 py-2">{fmtDate(row.createdAt)}</td>
                <td className="px-3 py-2">
                  <Link
                    href={`/admin/resellers/applications/${row.id}`}
                    className="underline"
                  >
                    {row.contactEmail}
                  </Link>
                </td>
                <td className="px-3 py-2">
                  {row.messagingChannel} {row.messagingHandle}
                </td>
                <td className="px-3 py-2">{row.country}</td>
                <td className="px-3 py-2">{row.validationScore}</td>
                <td className="px-3 py-2">
                  <StatusBadge status={row.validationTier} />
                </td>
                <td className="px-3 py-2">
                  {row.hardGatesPassed ? 'Passed' : 'Not passed'}
                </td>
                <td className="px-3 py-2">{row.softFlagCount}</td>
                <td className="px-3 py-2">{fmtDate(row.phoneVerifiedAt)}</td>
                <td className="px-3 py-2">{row.utilityBillIssuedOn}</td>
                <td className="px-3 py-2">
                  <StatusBadge status={row.status} />
                </td>
              </tr>
            ))}
            {data && data.applications.length === 0 ? (
              <tr>
                <td className="px-3 py-4" colSpan={HEADINGS.length}>
                  No applications.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-2 text-sm">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </Button>
        <span>
          Page {page} of {pages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
