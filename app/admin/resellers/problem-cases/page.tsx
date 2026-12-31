'use client';

/**
 * Admin: buyers' problem cases. An appeal is decided here: look at the payment slip, then accept
 * (DavinTrade issues the buyer a 30-day code) or reject with a reason the buyer is shown. No code is
 * ever unlocked here.
 *
 * @module app/admin/resellers/problem-cases/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { AdminCaseDto } from '@/lib/reseller/case-admin-ops';

import { adminApi, fmtDateTime, usd } from '../_lib/api';
import { ErrorLine, StatusBadge } from '../_lib/ui';

const API = '/api/admin/resellers/problem-cases';

const KIND_LABELS: Record<string, string> = {
  LOCKED: 'Code still locked',
  NOT_FOUND: 'Code does not exist',
  CANCELLED: 'Cancelled or expired code',
  USED_BY_ANOTHER: 'Used by another account',
};

const endings = (codes: string[]): string =>
  codes.map((last4) => `...${last4}`).join(', ');

/** What a dishonest appeal would hide. */
function Facts({ item }: { item: AdminCaseDto }): React.ReactElement {
  return (
    <ul className="space-y-1 text-muted-foreground">
      {item.codeStatus ? (
        <li>
          {`Code now: ${item.codeStatus}${item.codeUsedByOther ? ', used by another account' : ''}`}
        </li>
      ) : null}
      {item.buyerCodes.length > 0 ? (
        <li>
          {`Their codes from this reseller: ${item.buyerCodes
            .map((code) => `...${code.codeLast4} ${code.status}`)
            .join(', ')}`}
        </li>
      ) : null}
      {item.reopenedAt ? (
        <li>
          {`Reopened by the buyer ${fmtDateTime(item.reopenedAt)}${item.closedByLast4 ? `, after code ...${item.closedByLast4} had closed it` : ''}`}
        </li>
      ) : null}
      {item.slipSharedWith > 0 ? (
        <li className="font-medium text-red-600">
          {`The same slip image is on ${item.slipSharedWith} other ${item.slipSharedWith === 1 ? 'case' : 'cases'}.`}
        </li>
      ) : null}
    </ul>
  );
}

function Decision({
  item,
  busy,
  onDecide,
}: {
  item: AdminCaseDto;
  busy: boolean;
  onDecide: (body: {
    decision: 'GRANT' | 'REJECT';
    reason: string;
    resellerLiable: boolean;
    cancelOtherCodes: boolean;
  }) => void;
}): React.ReactElement {
  const [reason, setReason] = useState('');
  const [owes, setOwes] = useState(true);
  const [cancelOthers, setCancelOthers] = useState(true);
  const send = (decision: 'GRANT' | 'REJECT'): void =>
    onDecide({
      decision,
      reason: reason.trim(),
      resellerLiable: owes,
      cancelOtherCodes: cancelOthers,
    });
  return (
    <div className="space-y-2">
      {item.resellerId ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={owes}
            onChange={(event) => setOwes(event.target.checked)}
          />
          The reseller owes for this code
        </label>
      ) : null}
      {item.resellerId && item.kind === 'NOT_FOUND' ? (
        <p className="text-sm text-muted-foreground">
          This code is not in our system. Check that the slip names this
          reseller, or untick.
        </p>
      ) : null}
      {item.otherLockedCodes.length > 0 ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={cancelOthers}
            onChange={(event) => setCancelOthers(event.target.checked)}
          />
          {`Also cancel their other locked codes (${endings(item.otherLockedCodes)})`}
        </label>
      ) : null}
      <label className="block space-y-1 text-sm">
        <span>Reason, shown if you reject</span>
        <textarea
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
          rows={2}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => send('GRANT')}>
          Accept
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy || reason.trim() === ''}
          onClick={() => send('REJECT')}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}

export default function ProblemCasesPage(): React.ReactElement {
  const [cases, setCases] = useState<AdminCaseDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const r = await adminApi<{ cases: AdminCaseDto[] }>(API);
    if (r.ok && r.data) setCases(r.data.cases);
    setError(r.ok ? null : r.error);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (
    id: string,
    path: string,
    init: { method: string; json?: unknown }
  ): Promise<void> => {
    setBusy(id);
    const r = await adminApi(path, init);
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await load();
  };

  const viewSlip = async (id: string): Promise<void> => {
    const r = await adminApi<{ url: string }>(`${API}/${id}/slip`);
    if (!r.ok || !r.data) {
      setError(r.error);
      return;
    }
    window.open(r.data.url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Problem cases</h1>
        <p className="text-sm text-muted-foreground">
          Buyers whose reseller code did not work. Appeals waiting for you come
          first.{' '}
          <Link className="underline" href="/admin/resellers/obligations">
            Reseller obligations
          </Link>
        </p>
      </div>
      <ErrorLine message={error} />
      {cases.map((item) => (
        <Card key={item.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3 text-base">
              <StatusBadge status={item.status} />
              <span>{KIND_LABELS[item.kind] ?? item.kind}</span>
              {item.resellerId ? (
                <Link
                  className="underline"
                  href={`/admin/resellers/${item.resellerId}`}
                >
                  @{item.handle}
                </Link>
              ) : (
                <span>{item.handle ? `@${item.handle} (typed)` : '-'}</span>
              )}
              <span className="font-mono text-xs">
                {item.codeLast4 ? `...${item.codeLast4}` : ''}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>
              <span className="break-all">{item.buyerEmail ?? '-'}</span>{' '}
              <span className="text-muted-foreground">
                · {item.earlierCases} earlier cases · opened{' '}
                {fmtDateTime(item.openedAt)} · appeal from{' '}
                {fmtDateTime(item.appealFrom)}
              </span>
            </p>
            <Facts item={item} />
            {item.appealMessage ? (
              <p className="whitespace-pre-wrap break-words rounded border border-border p-3">
                {item.appealMessage}
              </p>
            ) : null}
            {item.hasSlip ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void viewSlip(item.id)}
              >
                View slip
              </Button>
            ) : (
              <p className="text-muted-foreground">No slip attached.</p>
            )}
            {item.decisionReason ? (
              <p className="text-muted-foreground">{item.decisionReason}</p>
            ) : null}
            {item.replacementCode ? (
              <p>
                DavinTrade code{' '}
                <span className="font-mono">{item.replacementCode}</span>
                {item.replacementRedeemedAt
                  ? ` · redeemed ${fmtDateTime(item.replacementRedeemedAt)}`
                  : ' · not redeemed yet'}
              </p>
            ) : null}
            {item.debtUsd ? (
              <div className="flex items-center gap-3">
                <span>
                  Reseller owes {usd(item.debtUsd)}
                  {item.debtSettledAt
                    ? ` · paid ${fmtDateTime(item.debtSettledAt)}`
                    : ''}
                </span>
                {item.debtSettledAt ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === item.id}
                    onClick={() =>
                      void act(item.id, `${API}/${item.id}/debt-settled`, {
                        method: 'POST',
                      })
                    }
                  >
                    Debt paid
                  </Button>
                )}
                {item.debtSettledAt ? null : (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy === item.id}
                    onClick={() =>
                      void act(item.id, `${API}/${item.id}/debt-waived`, {
                        method: 'POST',
                      })
                    }
                  >
                    Cancel debt
                  </Button>
                )}
              </div>
            ) : null}
            {item.status === 'APPEALED' ? (
              <Decision
                item={item}
                busy={busy === item.id}
                onDecide={(body) =>
                  void act(item.id, `${API}/${item.id}`, {
                    method: 'PATCH',
                    json: body,
                  })
                }
              />
            ) : null}
          </CardContent>
        </Card>
      ))}
      {cases.length === 0 && !error ? (
        <p className="text-sm text-muted-foreground">No problem cases.</p>
      ) : null}
    </div>
  );
}
