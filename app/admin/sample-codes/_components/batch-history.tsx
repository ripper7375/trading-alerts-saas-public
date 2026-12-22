'use client';

/** Every issue: date, issuing admin, holder, status counts, CSV export and revoking the rest. */

import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import type {
  SampleBatchDto,
  SampleBatchListDto,
} from '@/lib/sample-code/types';

import { adminApi, fmtDate } from '../../resellers/_lib/api';
import { ActionDialog, Field } from '../../resellers/_lib/ui';

import { Pager } from './pager';

export function BatchHistory({
  data,
  onPage,
  onViewCodes,
  onChanged,
}: {
  data: SampleBatchListDto;
  onPage: (page: number) => void;
  onViewCodes: (batch: SampleBatchDto) => void;
  onChanged: () => Promise<void>;
}): React.ReactElement {
  const [revoking, setRevoking] = useState<SampleBatchDto | null>(null);
  const [reason, setReason] = useState('');

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Batches ({data.pagination.total})
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Issued</th>
                <th className="px-4 py-2">Batch</th>
                <th className="px-4 py-2">By</th>
                <th className="px-4 py-2">Holder</th>
                <th className="px-4 py-2">Codes</th>
                <th className="px-4 py-2">Available</th>
                <th className="px-4 py-2">Redeemed</th>
                <th className="px-4 py-2">Expired</th>
                <th className="px-4 py-2">Revoked</th>
                <th className="px-4 py-2">Expires</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {data.batches.map((batch) => (
                <tr key={batch.id} className="border-b last:border-0">
                  <td className="px-4 py-2">{fmtDate(batch.createdAt)}</td>
                  <td className="px-4 py-2">
                    <span className="font-mono">{batch.batchNumber}</span>
                    {batch.campaign ? (
                      <span className="block text-xs text-muted-foreground">
                        {batch.campaign}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">{batch.issuedByLabel}</td>
                  <td className="px-4 py-2">
                    {batch.holderType === 'ADMIN'
                      ? `Admin: ${batch.holderLabel}`
                      : batch.holderLabel}
                  </td>
                  <td className="px-4 py-2">{batch.codeCount}</td>
                  <td className="px-4 py-2">{batch.counts.available}</td>
                  <td className="px-4 py-2">{batch.counts.redeemed}</td>
                  <td className="px-4 py-2">{batch.counts.expired}</td>
                  <td className="px-4 py-2">{batch.counts.revoked}</td>
                  <td className="px-4 py-2">{fmtDate(batch.expiresAt)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onViewCodes(batch)}
                    >
                      View codes
                    </Button>
                    <a
                      className="mx-1 rounded-md border px-3 py-1.5 text-sm"
                      href={`/api/admin/sample-codes/batches/${batch.id}/export`}
                      download
                    >
                      Export CSV
                    </a>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batch.counts.available === 0}
                      onClick={() => {
                        setReason('');
                        setRevoking(batch);
                      }}
                    >
                      Revoke unused
                    </Button>
                  </td>
                </tr>
              ))}
              {data.batches.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No batches yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Pager pagination={data.pagination} onPage={onPage} />

      <ActionDialog
        open={revoking !== null}
        title={`Revoke the unused codes of ${revoking?.batchNumber ?? ''}`}
        description={`${revoking?.counts.available ?? 0} unused, unexpired codes stop working. Redeemed codes are not affected.`}
        submitLabel="Revoke"
        destructive
        submitDisabled={reason.trim().length < 10}
        onClose={() => setRevoking(null)}
        onSubmit={async () => {
          if (!revoking) return null;
          const result = await adminApi(
            `/api/admin/sample-codes/batches/${revoking.id}/revoke-unused`,
            { json: { reason: reason.trim() } }
          );
          if (!result.ok) return result.error;
          await onChanged();
          return null;
        }}
      >
        <Field
          label="Reason (at least 10 characters)"
          htmlFor="sc-batch-reason"
        >
          <Textarea
            id="sc-batch-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </ActionDialog>
    </div>
  );
}
