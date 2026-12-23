'use client';

/**
 * One reseller's free samples (M5): their batches and codes, and issuing more. It reads and writes
 * through the M1 routes under `/api/admin/sample-codes/**`, filtered to this reseller. Issuing
 * checks the reseller, the contract and the cap again on the server.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import type {
  SampleBatchListDto,
  SampleHolderListDto,
} from '@/lib/sample-code/types';

import { BatchHistory } from '../../../sample-codes/_components/batch-history';
import { CodeList } from '../../../sample-codes/_components/code-list';
import { IssueForm } from '../../../sample-codes/_components/issue-form';
import { adminApi } from '../../_lib/api';
import { ErrorLine } from '../../_lib/ui';

export function SamplesTab({
  resellerId,
}: {
  resellerId: string;
}): React.ReactElement {
  const [holders, setHolders] = useState<SampleHolderListDto | null>(null);
  const [history, setHistory] = useState<SampleBatchListDto | null>(null);
  const [page, setPage] = useState(1);
  const [batch, setBatch] = useState<{
    id: string;
    batchNumber: string;
  } | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [holdersResult, historyResult] = await Promise.all([
      adminApi<SampleHolderListDto>('/api/admin/sample-codes/holders'),
      adminApi<SampleBatchListDto>(
        `/api/admin/sample-codes/batches?page=${page}&resellerId=${encodeURIComponent(resellerId)}`
      ),
    ]);
    if (holdersResult.data?.holders) setHolders(holdersResult.data);
    if (historyResult.data?.batches) setHistory(historyResult.data);
    setError(holdersResult.error ?? historyResult.error);
  }, [page, resellerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const canIssue = holders?.holders.some((h) => h.resellerId === resellerId);

  return (
    <div className="space-y-4">
      {holders && !holders.program.enabled ? (
        <p role="status" className="text-sm text-muted-foreground">
          The free sample program is switched off, so codes cannot be redeemed
          yet.
        </p>
      ) : null}
      <ErrorLine message={error} />

      {holders && !canIssue ? (
        <p className="text-sm text-muted-foreground">
          This reseller cannot be issued free samples right now: it takes an
          active profile with a running contract.
        </p>
      ) : null}
      {canIssue ? (
        <Button
          type="button"
          variant={issuing ? 'outline' : 'default'}
          onClick={() => setIssuing((open) => !open)}
        >
          {issuing ? 'Close' : 'Issue free samples'}
        </Button>
      ) : null}
      {issuing && holders && canIssue ? (
        <IssueForm data={holders} resellerId={resellerId} onIssued={load} />
      ) : null}

      {history ? (
        <BatchHistory
          data={history}
          onPage={setPage}
          onChanged={load}
          onViewCodes={(picked) =>
            setBatch({ id: picked.id, batchNumber: picked.batchNumber })
          }
        />
      ) : null}
      {batch ? (
        <CodeList
          resellerId={resellerId}
          batch={batch}
          onClearBatch={() => setBatch(null)}
          onChanged={load}
        />
      ) : null}
    </div>
  );
}
