'use client';

/**
 * Issue a batch to the signed-in admin ("Me") or to a reseller, showing the reseller's cap. On a
 * reseller's admin page the holder is fixed to that reseller.
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type {
  SampleBatchDto,
  SampleHolderListDto,
} from '@/lib/sample-code/types';

import { adminApi } from '../../resellers/_lib/api';
import { ErrorLine, Field, selectClass } from '../../resellers/_lib/ui';

const ME = 'ME';

export function IssueForm({
  data,
  onIssued,
  resellerId,
}: {
  data: SampleHolderListDto;
  onIssued: () => Promise<void>;
  /** A holder in `data.holders`; when set, only this reseller can be issued to. */
  resellerId?: string;
}): React.ReactElement {
  const { limits } = data;
  const holders = resellerId
    ? data.holders.filter((h) => h.resellerId === resellerId)
    : data.holders;
  const [holderId, setHolderId] = useState(resellerId ?? ME);
  const [count, setCount] = useState('5');
  const [ttlDays, setTtlDays] = useState(String(limits.ttlDays));
  const [campaign, setCampaign] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const reseller = holders.find((h) => h.resellerId === holderId);
  const room = reseller
    ? Math.max(0, reseller.cap - reseller.outstanding)
    : null;
  const max =
    room === null ? limits.maxBatchSize : Math.min(limits.maxBatchSize, room);
  const n = Number(count);
  const days = Number(ttlDays);
  const valid =
    Number.isInteger(n) &&
    n >= 1 &&
    n <= max &&
    Number.isInteger(days) &&
    days >= 7 &&
    days <= 365;

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    const result = await adminApi<SampleBatchDto>(
      '/api/admin/sample-codes/batches',
      {
        json: {
          holderType: reseller ? 'RESELLER' : 'ADMIN',
          ...(reseller ? { resellerId: reseller.resellerId } : {}),
          count: n,
          ttlDays: days,
          campaign: campaign.trim(),
          note: note.trim(),
        },
      }
    );
    setBusy(false);
    if (!result.ok || !result.data) {
      setError(result.error);
      return;
    }
    setDone(
      `Issued ${result.data.codeCount} codes in batch ${result.data.batchNumber}.`
    );
    await onIssued();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Issue free sample codes</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="max-w-md space-y-3" onSubmit={(e) => void submit(e)}>
          <Field label="Holder" htmlFor="sc-holder">
            <select
              id="sc-holder"
              className={selectClass}
              value={holderId}
              onChange={(e) => setHolderId(e.target.value)}
            >
              {resellerId ? null : <option value={ME}>Me</option>}
              {holders.map((h) => (
                <option key={h.resellerId} value={h.resellerId}>
                  {h.partnerHandle} - {h.fullLegalName} ({h.outstanding} of{' '}
                  {h.cap} unused)
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Number of codes"
            htmlFor="sc-count"
            hint={
              reseller
                ? `At most ${max}: ${reseller.outstanding} of ${reseller.cap} unused codes are outstanding.`
                : `At most ${max} per batch.`
            }
          >
            <Input
              id="sc-count"
              type="number"
              min={1}
              max={max}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </Field>
          <Field
            label="Codes expire after (days)"
            htmlFor="sc-ttl"
            hint={`7 to 365. Each code starts a ${limits.trialDays}-day PRO trial.`}
          >
            <Input
              id="sc-ttl"
              type="number"
              min={7}
              max={365}
              value={ttlDays}
              onChange={(e) => setTtlDays(e.target.value)}
            />
          </Field>
          <Field label="Campaign (optional)" htmlFor="sc-campaign">
            <Input
              id="sc-campaign"
              maxLength={80}
              value={campaign}
              onChange={(e) => setCampaign(e.target.value)}
            />
          </Field>
          <Field label="Note (optional)" htmlFor="sc-note">
            <Textarea
              id="sc-note"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <ErrorLine message={error} />
          {done ? (
            <p role="status" className="text-sm text-green-700">
              {done}
            </p>
          ) : null}
          <Button type="submit" disabled={busy || !valid}>
            {busy ? 'Working...' : 'Issue codes'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
