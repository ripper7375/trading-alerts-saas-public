'use client';

/**
 * Admin: moderation of customer reviews of resellers (Stage 2). Held reviews are approved or
 * hidden, reported ones hidden or the report dismissed, hidden ones restored. A review is hidden only
 * for personal data, abuse, off-topic content or proven fakery, never because it is negative.
 *
 * @module app/admin/resellers/reviews/page
 */

import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type {
  AdminReviewDto,
  ReviewDecision,
  ReviewQueue,
} from '@/lib/reseller/review-admin-ops';
import { REVIEW_REASONS, type ReviewReason } from '@/lib/reseller/review-text';

import { adminApi, fmtDateTime } from '../_lib/api';
import { ErrorLine, StatusBadge, selectClass } from '../_lib/ui';

const API = '/api/admin/resellers/reviews';

const QUEUES: Array<[ReviewQueue, string]> = [
  ['HELD', 'Held'],
  ['REPORTED', 'Reported'],
  ['HIDDEN', 'Hidden'],
];

const REASON_LABELS: Record<ReviewReason, string> = {
  PERSONAL_DATA: 'Personal data',
  ABUSE: 'Abuse',
  OFF_TOPIC: 'Not about this reseller',
  FAKE: 'Provably false',
};

const NOTE_MIN = 10;

function HideForm({
  id,
  busy,
  onHide,
  onCancel,
}: {
  id: string;
  busy: boolean;
  onHide: (reason: ReviewReason, note: string) => void;
  onCancel: () => void;
}): React.ReactElement {
  const [reason, setReason] = useState<ReviewReason | ''>('');
  const [note, setNote] = useState('');
  const ready = reason !== '' && note.trim().length >= NOTE_MIN;
  return (
    <div className="space-y-2 border-t pt-2">
      <label className="block text-xs" htmlFor={`reason-${id}`}>
        Reason
      </label>
      <select
        id={`reason-${id}`}
        className={selectClass}
        value={reason}
        onChange={(e) => setReason(e.target.value as ReviewReason)}
      >
        <option value="">Choose one</option>
        {REVIEW_REASONS.map((value) => (
          <option key={value} value={value}>
            {REASON_LABELS[value]}
          </option>
        ))}
      </select>
      <label className="block text-xs" htmlFor={`note-${id}`}>
        Note
      </label>
      <textarea
        id={`note-${id}`}
        className="w-full rounded-md border bg-background px-2 py-1 text-sm"
        maxLength={500}
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="space-x-2">
        <Button
          size="sm"
          variant="destructive"
          disabled={busy || !ready}
          onClick={() => reason !== '' && onHide(reason, note.trim())}
        >
          Hide review
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export default function ReviewModerationPage(): React.ReactElement {
  const [queue, setQueue] = useState<ReviewQueue>('HELD');
  const [reviews, setReviews] = useState<AdminReviewDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [hiding, setHiding] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const r = await adminApi<{ reviews: AdminReviewDto[] }>(
      `${API}?filter=${queue}`
    );
    if (r.ok && r.data) setReviews(r.data.reviews);
    setError(r.ok ? null : r.error);
  }, [queue]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (
    id: string,
    decision: ReviewDecision
  ): Promise<void> => {
    setBusy(id);
    const r = await adminApi(`${API}/${id}`, {
      method: 'PATCH',
      json: decision,
    });
    setBusy(null);
    setHiding(null);
    await load();
    // after the reload, so the refusal stays on screen
    if (!r.ok) setError(r.error);
  };

  return (
    <div className="space-y-4 p-4">
      <div>
        <Link href="/admin/resellers" className="text-sm underline">
          Resellers
        </Link>
        <h1 className="text-2xl font-semibold">Reviews</h1>
        <p className="text-sm text-muted-foreground">
          Hide a review only for personal data, abuse, unrelated content or
          proven fakery, never because it is negative.
        </p>
      </div>
      <div className="flex gap-2">
        {QUEUES.map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={queue === value ? 'default' : 'outline'}
            aria-pressed={queue === value}
            onClick={() => {
              setReviews([]);
              setHiding(null);
              setQueue(value);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <ErrorLine message={error} />
      {reviews.length === 0 ? (
        <p className="text-sm text-muted-foreground">No reviews here.</p>
      ) : null}
      {reviews.map((review) => (
        <Card key={review.id}>
          <CardContent className="space-y-2 pt-6 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">@{review.partnerHandle}</span>
              <span>{review.rating}/5</span>
              <StatusBadge status={review.status} />
              <span className="text-muted-foreground">
                {fmtDateTime(review.createdAt)}
              </span>
              <span className="break-all">{review.authorEmail ?? '-'}</span>
            </div>
            <p className="whitespace-pre-line break-words" dir="auto">
              {review.body ?? '(no comment)'}
            </p>
            {review.failedCode ? (
              <p className="font-medium">
                {`Code did not work: ${review.failedCode.answer}, now ${review.failedCode.codeStatus}, tried by ${review.failedCode.accounts} ${review.failedCode.accounts === 1 ? 'account' : 'accounts'}`}
              </p>
            ) : null}
            {review.reportReason ? (
              <p>
                Reported: {REASON_LABELS[review.reportReason]}
                {review.reportNote ? ` - ${review.reportNote}` : ''}
              </p>
            ) : null}
            {review.hiddenReason ? (
              <p>
                Hidden before: {REASON_LABELS[review.hiddenReason]}
                {review.hiddenNote ? ` - ${review.hiddenNote}` : ''}
              </p>
            ) : null}
            <div className="space-x-2">
              {review.status === 'HELD' ? (
                <Button
                  size="sm"
                  disabled={busy === review.id}
                  onClick={() => void decide(review.id, { action: 'APPROVE' })}
                >
                  Approve
                </Button>
              ) : null}
              {review.status === 'HELD' || review.status === 'PUBLISHED' ? (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy === review.id || hiding === review.id}
                  onClick={() => setHiding(review.id)}
                >
                  Hide
                </Button>
              ) : null}
              {review.reportReason ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === review.id}
                  onClick={() =>
                    void decide(review.id, { action: 'DISMISS_REPORT' })
                  }
                >
                  Dismiss report
                </Button>
              ) : null}
              {review.status === 'HIDDEN' ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === review.id}
                  onClick={() => void decide(review.id, { action: 'RESTORE' })}
                >
                  Restore
                </Button>
              ) : null}
            </div>
            {hiding === review.id ? (
              <HideForm
                id={review.id}
                busy={busy === review.id}
                onCancel={() => setHiding(null)}
                onHide={(reason, note) =>
                  void decide(review.id, { action: 'HIDE', reason, note })
                }
              />
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
