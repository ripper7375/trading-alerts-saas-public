'use client';

/**
 * Admin: one reseller (Reseller Milestones 3 and 4). Tabs: Overview & Contract, Codes & Batches,
 * Wholesale Settlements & Unlock, Video Compliance & Spark Ads, Day-30 View Bonuses, Free samples,
 * Audit Trail.
 * Privileged actions (payout reveal, confirm, refund, breach, View Bonus decisions) ask for a fresh
 * authenticator code through the same Step-Up as payout batches.
 *
 * @module app/admin/resellers/[id]/page
 */

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { adminApi } from '../_lib/api';
import type { DetailResponse, VideosResponse } from '../_lib/types';
import { StatusBadge } from '../_lib/ui';

import { AuditTab } from './_tabs/audit';
import { BonusesTab } from './_tabs/bonuses';
import { CodesTab } from './_tabs/codes';
import { OverviewTab } from './_tabs/overview';
import { SamplesTab } from './_tabs/samples';
import { SettlementsTab } from './_tabs/settlements';
import { VideosTab } from './_tabs/videos';

const TABS = [
  'overview',
  'codes',
  'settlements',
  'videos',
  'bonuses',
  'samples',
  'audit',
];

export default function AdminResellerDetailPage(): React.ReactElement {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  // `?tab=` lets another page (the crypto ledger) open the tab where a row is completed
  const requestedTab = useSearchParams()?.get('tab') ?? '';
  const initialTab = TABS.includes(requestedTab) ? requestedTab : 'overview';
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [videoData, setVideoData] = useState<VideosResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const [r, v] = await Promise.all([
      adminApi<DetailResponse>(`/api/admin/resellers/${id}`),
      adminApi<VideosResponse>(`/api/admin/resellers/${id}/videos`),
    ]);
    if (r.ok && r.data) {
      setDetail(r.data);
      setError(null);
    } else setError(r.error);
    if (v.ok && v.data) setVideoData(v.data);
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

      <Tabs defaultValue={initialTab}>
        <TabsList>
          <TabsTrigger value="overview">Overview &amp; Contract</TabsTrigger>
          <TabsTrigger value="codes">Codes &amp; Batches</TabsTrigger>
          <TabsTrigger value="settlements">
            Wholesale Settlements &amp; Unlock
          </TabsTrigger>
          <TabsTrigger value="videos">
            Video Compliance &amp; Spark Ads
          </TabsTrigger>
          <TabsTrigger value="bonuses">Day-30 View Bonuses</TabsTrigger>
          <TabsTrigger value="samples">Free samples</TabsTrigger>
          <TabsTrigger value="audit">Audit Trail</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab
            profile={detail.reseller}
            contracts={detail.contracts}
            trusted={detail.trusted}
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
        <TabsContent value="videos">
          <VideosTab
            resellerId={id}
            videos={videoData?.videos ?? []}
            complianceStrikes={
              videoData?.complianceStrikes ?? detail.reseller.complianceStrikes
            }
            canSubmit={
              detail.reseller.status === 'ACTIVE' &&
              detail.contracts.some(
                (c) =>
                  c.status === 'ACTIVE' &&
                  new Date(c.startDate).getTime() <= Date.now() &&
                  new Date(c.endDate).getTime() > Date.now()
              )
            }
            reload={load}
          />
        </TabsContent>
        <TabsContent value="bonuses">
          <BonusesTab
            payoutWallet={detail.reseller.payoutWalletTrc20}
            contracts={detail.contracts}
            videos={videoData?.videos ?? []}
            claims={videoData?.bonusClaims ?? []}
            taxDocStatus={
              videoData?.taxDocStatus ?? detail.reseller.taxDocStatus
            }
            reload={load}
          />
        </TabsContent>
        <TabsContent value="samples">
          <SamplesTab resellerId={id} />
        </TabsContent>
        <TabsContent value="audit">
          <AuditTab audit={detail.audit} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
