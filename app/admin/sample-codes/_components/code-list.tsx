'use client';

/**
 * Codes, either the admin's own stock (`mine`: copy code or link, mark handed out) or a search
 * over every code by holder, status, batch and last four characters. Codes are shown in full
 * (admin only); the share link keeps the code after `#`, which never reaches a server.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  SAMPLE_CODE_STATUSES,
  type SampleCodeDto,
  type SampleCodeListDto,
  type SampleHolderDto,
} from '@/lib/sample-code/types';

import { adminApi, fmtDate } from '../../resellers/_lib/api';
import {
  ActionDialog,
  Field,
  StatusBadge,
  selectClass,
} from '../../resellers/_lib/ui';

import { Pager } from './pager';

export const redeemLinkOf = (origin: string, code: string): string =>
  `${origin}/redeem#code=${code}`;

export function CodeList({
  mine = false,
  resellerId,
  holders = [],
  batch = null,
  onClearBatch,
  onChanged,
}: {
  mine?: boolean;
  /** Fixes the list to one reseller (the reseller's admin page): no holder to switch to. */
  resellerId?: string;
  holders?: SampleHolderDto[];
  /** Set by "View codes" in the history. */
  batch?: { id: string; batchNumber: string } | null;
  onClearBatch?: () => void;
  onChanged: () => Promise<void>;
}): React.ReactElement {
  const [status, setStatus] = useState('');
  const [holder, setHolder] = useState('');
  const [last4, setLast4] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<SampleCodeListDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<SampleCodeDto | null>(null);
  const [handing, setHanding] = useState<SampleCodeDto | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  const batchId = batch?.id;
  const complete = last4.length === 4;

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page) });
    if (mine) params.set('mine', '1');
    if (status) params.set('status', status);
    if (resellerId) {
      params.set('resellerId', resellerId);
    } else if (holder === 'ADMIN' || holder === 'RESELLER') {
      params.set('holderType', holder);
    } else if (holder) {
      params.set('resellerId', holder);
    }
    if (batchId) params.set('batchId', batchId);
    if (complete) params.set('last4', last4);
    const result = await adminApi<SampleCodeListDto>(
      `/api/admin/sample-codes?${params}`
    );
    if (result.ok && result.data) {
      setList(result.data);
      setError(null);
    } else setError(result.error);
  }, [page, mine, resellerId, status, holder, batchId, last4, complete]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [batchId]);

  const copy = async (key: string, text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setError('Could not copy. Select the code and copy it by hand.');
    }
  };

  const changed = async (): Promise<void> => {
    await load();
    await onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter codes by status"
          className={`${selectClass} max-w-[12rem]`}
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value);
          }}
        >
          <option value="">All statuses</option>
          {SAMPLE_CODE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {mine || resellerId ? null : (
          <>
            <select
              aria-label="Filter codes by holder"
              className={`${selectClass} max-w-[16rem]`}
              value={holder}
              onChange={(e) => {
                setPage(1);
                setHolder(e.target.value);
              }}
            >
              <option value="">All holders</option>
              <option value="ADMIN">Admin-held</option>
              <option value="RESELLER">Reseller-held</option>
              {holders.map((h) => (
                <option key={h.resellerId} value={h.resellerId}>
                  {h.partnerHandle}
                </option>
              ))}
            </select>
            <Input
              aria-label="Last 4 characters of the code"
              className="max-w-[10rem] font-mono uppercase"
              placeholder="Last 4"
              maxLength={4}
              value={last4}
              onChange={(e) => {
                setPage(1);
                setLast4(e.target.value.toUpperCase());
              }}
            />
          </>
        )}
        {batch ? (
          <Button variant="outline" size="sm" onClick={onClearBatch}>
            Batch {batch.batchNumber}: show all
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {mine ? 'My codes' : 'Codes'}{' '}
            {list ? `(${list.pagination.total})` : ''}
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Label</th>
                <th className="px-4 py-2">Code</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Expires</th>
                <th className="px-4 py-2">Handed out</th>
                <th className="px-4 py-2">Redeemed</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {(list?.codes ?? []).map((c) => (
                <tr key={c.id} className="border-b last:border-0">
                  <td className="px-4 py-2 font-mono">{c.sequenceLabel}</td>
                  <td className="px-4 py-2 font-mono">{c.code}</td>
                  <td className="px-4 py-2">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="px-4 py-2">{fmtDate(c.expiresAt)}</td>
                  <td className="px-4 py-2">
                    {fmtDate(c.handedOutAt)}
                    {c.handedOutNote ? (
                      <span className="block text-xs text-muted-foreground">
                        {c.handedOutNote}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">{fmtDate(c.redeemedAt)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void copy(`code:${c.id}`, c.code)}
                    >
                      {copied === `code:${c.id}` ? 'Copied' : 'Copy code'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void copy(
                          `link:${c.id}`,
                          redeemLinkOf(window.location.origin, c.code)
                        )
                      }
                    >
                      {copied === `link:${c.id}` ? 'Copied' : 'Copy link'}
                    </Button>
                    {mine && c.status !== 'REVOKED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mr-1"
                        onClick={() => {
                          setNote(c.handedOutNote ?? '');
                          setHanding(c);
                        }}
                      >
                        {c.handedOutAt ? 'Edit note' : 'Mark handed out'}
                      </Button>
                    ) : null}
                    {c.status === 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReason('');
                          setRevoking(c);
                        }}
                      >
                        Revoke
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {list && list.codes.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No codes.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
      {list ? <Pager pagination={list.pagination} onPage={setPage} /> : null}

      <ActionDialog
        open={revoking !== null}
        title={`Revoke ${revoking?.sequenceLabel ?? 'code'}`}
        description="The code stops working. This cannot be undone."
        submitLabel="Revoke"
        destructive
        submitDisabled={reason.trim().length < 10}
        onClose={() => setRevoking(null)}
        onSubmit={async () => {
          if (!revoking) return null;
          const result = await adminApi(
            `/api/admin/sample-codes/${revoking.id}/revoke`,
            { json: { reason: reason.trim() } }
          );
          if (!result.ok) return result.error;
          await changed();
          return null;
        }}
      >
        <Field label="Reason (at least 10 characters)" htmlFor="sc-reason">
          <Textarea
            id="sc-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={handing !== null}
        title={`Handed out: ${handing?.sequenceLabel ?? ''}`}
        submitLabel="Save"
        onClose={() => setHanding(null)}
        onSubmit={async () => {
          if (!handing) return null;
          const result = await adminApi(
            `/api/admin/sample-codes/${handing.id}`,
            { method: 'PATCH', json: { note: note.trim() } }
          );
          if (!result.ok) return result.error;
          await changed();
          return null;
        }}
      >
        <Field
          label="Note (optional)"
          htmlFor="sc-handed-note"
          hint="A short label such as a campaign or channel. No names, e-mail addresses or phone numbers."
        >
          <Input
            id="sc-handed-note"
            maxLength={80}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </ActionDialog>
    </div>
  );
}
