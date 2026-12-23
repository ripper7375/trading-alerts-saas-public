'use client';

/**
 * Free sample codes: the admin console. Basic counts, the funnel (M5), issuing, batch history, code
 * search and the admin's own stock. Admin
 * pages carry English text; `app/admin/layout.tsx` guards the role and two-factor session, and
 * every `/api/admin/sample-codes/**` call checks it again.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { SampleFunnelSummaryDto } from '@/lib/sample-code/reporting';
import type {
  SampleBatchListDto,
  SampleHolderListDto,
} from '@/lib/sample-code/types';

import { adminApi } from '../resellers/_lib/api';
import { ErrorLine } from '../resellers/_lib/ui';

import { BatchHistory } from './_components/batch-history';
import { CodeList } from './_components/code-list';
import { FunnelSummary } from './_components/funnel-summary';
import { IssueForm } from './_components/issue-form';

const COUNTS = [
  ['issued', 'Issued'],
  ['available', 'Available'],
  ['redeemed', 'Redeemed'],
  ['expired', 'Expired'],
  ['revoked', 'Revoked'],
] as const;

export default function SampleCodesAdminPage(): React.ReactElement {
  const [tab, setTab] = useState('issue');
  const [holders, setHolders] = useState<SampleHolderListDto | null>(null);
  const [history, setHistory] = useState<SampleBatchListDto | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [summary, setSummary] = useState<SampleFunnelSummaryDto | null>(null);
  const [batch, setBatch] = useState<{
    id: string;
    batchNumber: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [holdersResult, historyResult, summaryResult] = await Promise.all([
      adminApi<SampleHolderListDto>('/api/admin/sample-codes/holders'),
      adminApi<SampleBatchListDto>(
        `/api/admin/sample-codes/batches?page=${historyPage}`
      ),
      adminApi<SampleFunnelSummaryDto>('/api/admin/sample-codes/summary'),
    ]);
    if (holdersResult.data) setHolders(holdersResult.data);
    if (historyResult.data) setHistory(historyResult.data);
    if (summaryResult.data?.totals) setSummary(summaryResult.data);
    setError(holdersResult.error ?? historyResult.error ?? summaryResult.error);
  }, [historyPage]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Free samples</h2>
        <p className="text-sm text-muted-foreground">
          Codes that start a short PRO trial for someone who never had PRO.
        </p>
      </div>

      {holders && !holders.program.enabled ? (
        <p
          role="status"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm"
        >
          The free sample program is switched off
          {holders.program.envKillSwitch ? ' by the environment' : ''}, so codes
          cannot be redeemed yet. Their expiry still counts from the day of
          issue.
        </p>
      ) : null}
      <ErrorLine message={error} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {COUNTS.map(([key, label]) => (
          <Card key={key}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-2xl font-bold" data-testid={`count-${key}`}>
                {history ? history.totals[key] : '-'}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {summary ? <FunnelSummary data={summary} /> : null}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="issue">Issue</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
          <TabsTrigger value="codes">Codes</TabsTrigger>
          <TabsTrigger value="mine">My codes</TabsTrigger>
        </TabsList>
        <TabsContent value="issue">
          {holders ? <IssueForm data={holders} onIssued={load} /> : null}
        </TabsContent>
        <TabsContent value="history">
          {history ? (
            <BatchHistory
              data={history}
              onPage={setHistoryPage}
              onChanged={load}
              onViewCodes={(picked) => {
                setBatch({ id: picked.id, batchNumber: picked.batchNumber });
                setTab('codes');
              }}
            />
          ) : null}
        </TabsContent>
        <TabsContent value="codes">
          <CodeList
            holders={holders?.holders}
            batch={batch}
            onClearBatch={() => setBatch(null)}
            onChanged={load}
          />
        </TabsContent>
        <TabsContent value="mine">
          <CodeList mine onChanged={load} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
