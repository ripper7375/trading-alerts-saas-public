'use client';

/**
 * Admin: one reseller (Reseller Milestone 3). Tabs: Overview & Contract, Codes & Batches,
 * Wholesale Settlements & Unlock, Audit Trail. The Video and Day-30 View Bonus tabs arrive with
 * Milestone 4. Privileged actions (payout reveal, confirm, refund, breach) ask for a fresh
 * authenticator code through the same Step-Up as payout batches.
 *
 * @module app/admin/resellers/[id]/page
 */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { adminApi } from '../_lib/api';
import type { DetailResponse } from '../_lib/types';
import { StatusBadge } from '../_lib/ui';

import { AuditTab } from './_tabs/audit';
import { CodesTab } from './_tabs/codes';
import { OverviewTab } from './_tabs/overview';
import { SettlementsTab } from './_tabs/settlements';

export default function AdminResellerDetailPage(): React.ReactElement {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const r = await adminApi<DetailResponse>(`/api/admin/resellers/${id}`);
    if (r.ok && r.data) {
      setDetail(r.data);
      setError(null);
    } else setError(r.error);
  }, [id]);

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
  if (!detail)
    return <div className="p-6 text-muted-foreground">Loading...</div>;

  const counts = detail.codeCounts;
  return (
    <div className="space-y-6 p-6">
      <div>
        <Link
          href="/admin/resellers"
          className="text-sm text-primary underline"
        >
          Back to resellers
        </Link>
        <h1 className="mt-2 flex items-center gap-3 text-2xl font-semibold">
          <span className="font-mono">{detail.reseller.partnerHandle}</span>
          <StatusBadge status={detail.reseller.status} />
        </h1>
        <p className="text-sm text-muted-foreground">
          Codes: {counts['PENDING_PAYMENT'] ?? 0} unpaid ·{' '}
          {counts['ACTIVE'] ?? 0} active · {counts['REDEEMED'] ?? 0} redeemed ·{' '}
          {counts['REVOKED'] ?? 0} revoked · {counts['EXPIRED'] ?? 0} expired
        </p>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview &amp; Contract</TabsTrigger>
          <TabsTrigger value="codes">Codes &amp; Batches</TabsTrigger>
          <TabsTrigger value="settlements">
            Wholesale Settlements &amp; Unlock
          </TabsTrigger>
          <TabsTrigger value="audit">Audit Trail</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab
            profile={detail.reseller}
            contracts={detail.contracts}
            reload={load}
          />
        </TabsContent>
        <TabsContent value="codes">
          <CodesTab
            resellerId={id}
            contracts={detail.contracts}
            reload={load}
          />
        </TabsContent>
        <TabsContent value="settlements">
          <SettlementsTab
            resellerId={id}
            contracts={detail.contracts}
            settlements={detail.settlements}
            reload={load}
          />
        </TabsContent>
        <TabsContent value="audit">
          <AuditTab audit={detail.audit} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
