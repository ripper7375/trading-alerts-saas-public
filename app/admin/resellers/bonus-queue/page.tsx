'use client';

/**
 * `/admin/resellers/bonus-queue` (View Bonus v2 M2): undecided claims sorted by the AI pre-screen.
 *
 *   GREEN   every check passed: may be batch-approved (up to 50, one authenticator code)
 *   AMBER   a person should look (uncertain reading, desktop screen, audit sample, AI failure)
 *   RED     a fraud or eligibility sign: look before anything
 *   PENDING the review has not finished
 *   MANUAL  screenshot claims: no AI review
 *
 * The lane only sorts. Batch approval sends the figures shown here; a claim that changed meanwhile
 * is skipped, never silently approved. Nothing is paid from this page.
 *
 * M3: a YouTube Shorts claim also shows what the YouTube API said (read-only). Where it verified the
 * video, its organic views and target share are the figures approved.
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { previewBonusUsd } from '@/lib/reseller/bonus-math';
import type { BonusQueueItem, QueueLane } from '@/lib/reseller/bonus-queue-ops';
import { BONUS_BATCH_APPROVE_MAX } from '@/lib/reseller/evidence-config';

import { adminApi, fmtDateTime, usd, withStepUp } from '../_lib/api';
import { ActionDialog, ErrorLine, StatusBadge } from '../_lib/ui';

interface QueueResponse {
  items: BonusQueueItem[];
  counts: Record<QueueLane, number>;
}

interface BatchAnswer {
  approved: Array<{ claimId: string }>;
  skipped: Array<{ claimId: string; code: string }>;
}

const LANES: QueueLane[] = ['GREEN', 'AMBER', 'RED', 'PENDING', 'MANUAL'];

const LANE_TONE: Record<QueueLane, string> = {
  GREEN: 'bg-green-100 text-green-800',
  AMBER: 'bg-amber-100 text-amber-800',
  RED: 'bg-red-100 text-red-800',
  PENDING: 'bg-slate-100 text-slate-700',
  MANUAL: 'bg-blue-100 text-blue-800',
};

const newKey = (): string => `bonus-batch-${crypto.randomUUID()}`;

/** The figures a batch approval sends for one GREEN claim: exactly what the table shows. */
function batchRow(item: BonusQueueItem) {
  const geo = item.figures?.geoPct;
  return {
    claimId: item.claimId,
    expectedViews: item.figures?.views ?? 0,
    ...(item.bonusGeoMode !== 'VIEWS_ONLY' && geo !== null && geo !== undefined
      ? { expectedTargetGeoSharePct: Number(geo) }
      : {}),
    expectedBotCheckPassed: true,
  };
}

const estimate = (item: BonusQueueItem): string | null =>
  item.figures?.views === null || item.figures?.views === undefined
    ? null
    : previewBonusUsd({
        verifiedOrganicViews: String(item.figures.views),
        ratePer1kUsd: item.ratePer1kUsd,
        capUsd: item.capUsd,
      });

const signed = (value: number): string => `${value > 0 ? '+' : ''}${value}%`;

/** The API's answer and how far the recording is from it. */
function ApiLine({ item }: { item: BonusQueueItem }) {
  const api = item.api;
  if (!api) return null;
  const tone =
    api.status === 'VERIFIED' ? 'text-green-700' : 'text-muted-foreground';
  return (
    <div className={`text-xs ${tone}`}>
      YouTube API {api.status}
      {api.status === 'VERIFIED' ? (
        <>
          {' '}
          · organic {api.organicViews ?? '-'} · target{' '}
          {api.targetGeoSharePct ?? '-'}% ·{' '}
          {api.paidViewsDetected ? 'ad traffic seen' : 'no ad traffic'}
          {api.viewsGapPct === null
            ? ''
            : ` · recording ${signed(api.viewsGapPct)}`}
        </>
      ) : api.errorCode ? (
        ` · ${api.errorCode}`
      ) : null}
    </div>
  );
}

export default function BonusQueuePage(): React.ReactElement {
  const [lane, setLane] = useState<QueueLane>('GREEN');
  const [data, setData] = useState<QueueResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState<{ key: string } | null>(null);
  const [botConfirmed, setBotConfirmed] = useState(false);

  const load = useCallback(async () => {
    const result = await adminApi<QueueResponse>(
      `/api/admin/resellers/bonus-claims/queue?lane=${lane}`
    );
    setError(result.error);
    if (result.data) {
      setData(result.data);
      const present = new Set(result.data.items.map((i) => i.claimId));
      setSelected((ids) => ids.filter((id) => present.has(id)));
    }
  }, [lane]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items ?? [];
  const chosen = items.filter(
    (i) => i.lane === 'GREEN' && selected.includes(i.claimId)
  );

  const toggle = (claimId: string): void =>
    setSelected((ids) =>
      ids.includes(claimId)
        ? ids.filter((id) => id !== claimId)
        : ids.length >= BONUS_BATCH_APPROVE_MAX
          ? ids
          : [...ids, claimId]
    );

  const selectAll = (): void =>
    setSelected(
      items
        .filter((i) => i.lane === 'GREEN')
        .slice(0, BONUS_BATCH_APPROVE_MAX)
        .map((i) => i.claimId)
    );

  const view = async (item: BonusQueueItem): Promise<void> => {
    const r = await adminApi<{ url: string }>(
      `/api/admin/resellers/bonus-claims/${item.claimId}/screenshot`
    );
    if (r.ok && r.data) window.open(r.data.url, '_blank', 'noopener');
    else setError(r.error);
  };

  const retry = async (item: BonusQueueItem): Promise<void> => {
    const r = await adminApi(
      `/api/admin/resellers/bonus-claims/${item.claimId}/retry-ai`,
      { method: 'POST' }
    );
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setMessage('Pre-screen queued again. Refresh in a minute or two.');
    await load();
  };

  const approve = async (code: string): Promise<string | null> => {
    if (!confirming) return null;
    const r = await withStepUp<BatchAnswer>(
      code,
      '/api/admin/resellers/bonus-claims/batch-decide',
      { action: 'APPROVE', claims: chosen.map(batchRow) },
      'POST',
      { 'Idempotency-Key': confirming.key }
    );
    if (r.status === 504) {
      // the outcome is unknown: show the queue as it now is before anything is retried
      setSelected([]);
      setMessage(
        'The server took too long. The list below was reloaded: check it before approving again.'
      );
      await load();
      return null;
    }
    if (!r.ok) return r.error;
    const answer = r.data;
    const skipped = answer?.skipped ?? [];
    setSelected([]);
    setMessage(
      `${answer?.approved.length ?? 0} approved, ${skipped.length} skipped` +
        (skipped.length > 0
          ? `: ${skipped.map((s) => `${s.claimId.slice(-6)} ${s.code}`).join(', ')}`
          : '')
    );
    await load();
    return null;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">View Bonus queue</h1>
          <p className="text-sm text-muted-foreground">
            The AI pre-screen only sorts. You decide every payment.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/admin/resellers">Resellers</Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="tablist">
        {LANES.map((l) => (
          <Button
            key={l}
            role="tab"
            aria-selected={lane === l}
            size="sm"
            variant={lane === l ? 'default' : 'outline'}
            onClick={() => {
              setLane(l);
              setSelected([]);
            }}
          >
            {l} ({data?.counts[l] ?? 0})
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {message ? (
        <p className="rounded border bg-muted px-3 py-2 text-sm" role="status">
          {message}
        </p>
      ) : null}
      <ErrorLine message={error} />

      {lane === 'GREEN' && items.length > 0 ? (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={selectAll}>
            Select up to {BONUS_BATCH_APPROVE_MAX}
          </Button>
          <Button
            size="sm"
            disabled={chosen.length === 0}
            onClick={() => {
              setBotConfirmed(false);
              setConfirming({ key: newKey() });
            }}
          >
            Batch approve ({chosen.length})
          </Button>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2" />
              <th className="px-3 py-2">Filed</th>
              <th className="px-3 py-2">Reseller / video</th>
              <th className="px-3 py-2">AI reading</th>
              <th className="px-3 py-2">Estimate</th>
              <th className="px-3 py-2">Why</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.claimId}
                className="border-b align-top last:border-0"
              >
                <td className="px-3 py-2">
                  {item.lane === 'GREEN' ? (
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.videoTitle}`}
                      checked={selected.includes(item.claimId)}
                      onChange={() => toggle(item.claimId)}
                    />
                  ) : null}
                </td>
                <td className="px-3 py-2">{fmtDateTime(item.createdAt)}</td>
                <td className="px-3 py-2">
                  <Link
                    className="font-medium underline"
                    href={`/admin/resellers/${item.resellerId}`}
                  >
                    {item.partnerHandle}
                  </Link>{' '}
                  <StatusBadge status={item.status} />
                  <div>{item.videoTitle}</div>
                  <div className="text-xs text-muted-foreground">
                    {item.platform} · {item.contractNumber}
                  </div>
                </td>
                <td className="px-3 py-2">
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${LANE_TONE[item.lane]}`}
                  >
                    {item.lane}
                  </span>
                  {item.ai ? (
                    <div className="text-xs text-muted-foreground">
                      views {item.ai.extractedViews ?? '-'} · target{' '}
                      {item.ai.extractedGeoPct ?? '-'}% (min{' '}
                      {item.minGeoSharePct}%) · confidence{' '}
                      {item.ai.confidence ?? '-'} · attempts {item.ai.attempts}
                    </div>
                  ) : (
                    <div className="text-xs text-muted-foreground">
                      reported views {item.reportedOrganicViews ?? '-'}
                    </div>
                  )}
                  <ApiLine item={item} />
                </td>
                <td className="px-3 py-2">{usd(estimate(item))}</td>
                <td className="max-w-xs px-3 py-2 text-xs">
                  {item.ai?.reasons.join(', ') || '-'}
                  {item.ai?.errorCode ? (
                    <div className="text-red-600">{item.ai.errorCode}</div>
                  ) : null}
                </td>
                <td className="space-x-2 space-y-1 px-3 py-2 text-right">
                  {item.hasEvidence ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void view(item)}
                    >
                      {item.evidenceType === 'VIDEO'
                        ? 'View recording'
                        : 'Screenshot'}
                    </Button>
                  ) : null}
                  {item.evidenceType === 'VIDEO' && item.hasEvidence ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void retry(item)}
                    >
                      Retry AI Pre-Screen
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
            {items.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-6 text-center text-muted-foreground"
                >
                  Nothing in this lane.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <ActionDialog
        open={confirming !== null}
        title={`Approve ${chosen.length} claim(s)`}
        description="Approves only. Nothing is paid. money-service recomputes each bonus from the figures below."
        submitLabel="Approve"
        stepUp
        submitDisabled={chosen.length === 0 || !botConfirmed}
        onClose={() => setConfirming(null)}
        onSubmit={approve}
      >
        <div className="max-h-64 overflow-auto rounded border">
          <table className="w-full text-xs">
            <thead className="border-b text-left text-muted-foreground">
              <tr>
                <th className="px-2 py-1">Reseller / video</th>
                <th className="px-2 py-1">Views</th>
                <th className="px-2 py-1">Target share</th>
                <th className="px-2 py-1">Bonus</th>
              </tr>
            </thead>
            <tbody>
              {chosen.map((item) => (
                <tr key={item.claimId} className="border-b last:border-0">
                  <td className="px-2 py-1">
                    {item.partnerHandle}: {item.videoTitle}
                  </td>
                  <td className="px-2 py-1">
                    {item.figures?.views}
                    {item.figures?.fromApi ? ' (YouTube API)' : ''}
                  </td>
                  <td className="px-2 py-1">
                    {item.bonusGeoMode === 'VIEWS_ONLY'
                      ? 'not required'
                      : `${item.figures?.geoPct}%`}
                  </td>
                  <td className="px-2 py-1">{usd(estimate(item))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={botConfirmed}
            onChange={(e) => setBotConfirmed(e.target.checked)}
          />
          Bot / paid-traffic check passed for every claim listed
        </label>
      </ActionDialog>
    </div>
  );
}
