'use client';

/**
 * Admin: treasury import (Milestone 4c). A CSV or JSON export is read in the browser and sent in
 * batches of 200 rows. Each batch needs its own authenticator code (a step-up token is good once),
 * and repeats are dropped by money-service, so a batch may be sent again.
 *
 * @module app/admin/remittance/treasury/page
 */

import React, { useState } from 'react';

import { ActionDialog, ErrorLine } from '@/app/admin/resellers/_lib/ui';
import { Button } from '@/components/ui/button';
import {
  parseTreasuryFile,
  TREASURY_BATCH_ROWS,
  TREASURY_COLUMNS,
  treasuryBatches,
  type TreasuryFileRow,
} from '@/lib/remittance/treasury-file';

import { idempotencyHeader, REMIT_API, remitStepUp } from '../_lib/api';

interface Result {
  importBatchId: string;
  inserted: number;
  duplicates: number;
  byStatus: Record<string, number>;
}

export default function RemittanceTreasuryPage(): React.ReactElement {
  const [batches, setBatches] = useState<TreasuryFileRow[][]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const read = async (file: File | undefined): Promise<void> => {
    setError(null);
    setResults([]);
    setBatches([]);
    if (!file) return;
    try {
      setBatches(treasuryBatches(parseTreasuryFile(await file.text())));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Cannot read it');
    }
  };

  const next = results.length;
  const rows = batches.reduce((sum, batch) => sum + batch.length, 0);

  const send = async (code: string): Promise<string | null> => {
    const batch = batches[next];
    if (!batch) return null;
    const answer = await remitStepUp<Result>(
      code,
      `${REMIT_API}/treasury/import`,
      { rows: batch },
      'POST',
      idempotencyHeader()
    );
    if (!answer.ok || !answer.data) return answer.error ?? 'Refused';
    const result = answer.data;
    setResults((current) => [...current, result]);
    return null;
  };

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">Treasury import</h2>
      <p className="text-sm text-muted-foreground">
        CSV with a header row, or a JSON array. Columns:{' '}
        {TREASURY_COLUMNS.join(', ')}. Dates are ISO 8601 with a zone.
      </p>
      <input
        type="file"
        accept=".csv,.json,text/csv,application/json"
        onChange={(event) => void read(event.target.files?.[0])}
        className="block text-sm"
      />
      <ErrorLine message={error} />
      {batches.length > 0 ? (
        <div className="space-y-2 text-sm">
          <p>
            {rows} rows in {batches.length} batch
            {batches.length === 1 ? '' : 'es'} of up to {TREASURY_BATCH_ROWS}.
            Sent: {results.length}.
          </p>
          {next < batches.length ? (
            <Button onClick={() => setSending(true)}>
              Send batch {next + 1} of {batches.length}
            </Button>
          ) : (
            <p role="status">All batches sent.</p>
          )}
          {results.map((result, index) => (
            <p key={result.importBatchId}>
              Batch {index + 1}: {result.inserted} new, {result.duplicates}{' '}
              already there ({JSON.stringify(result.byStatus)}) ·{' '}
              {result.importBatchId}
            </p>
          ))}
        </div>
      ) : null}
      <ActionDialog
        open={sending}
        title={`Send batch ${next + 1}`}
        submitLabel="Send"
        stepUp
        onClose={() => setSending(false)}
        onSubmit={send}
      />
    </div>
  );
}
