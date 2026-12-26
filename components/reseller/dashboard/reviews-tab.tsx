'use client';

/**
 * The reseller's "Reviews" tab: the published reviews about them, one reply each and a report.
 * Nothing here leads back to a customer: a shortened name, a country and a month.
 *
 * @module components/reseller/dashboard/reviews-tab
 */

import { useCallback, useEffect, useState } from 'react';

import {
  countryName,
  flagEmoji,
} from '@/components/reseller/directory/directory-card';
import { Stars } from '@/components/reseller/directory/reviews-view';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import type { PortalReviewDto, ReviewReason } from '@/lib/reseller/reviews';

const API = '/api/reseller/reviews';

interface ReviewList {
  reviews: PortalReviewDto[];
  page: number;
  totalPages: number;
  ratingCount: number;
  ratingAverage: number | null;
}

const fieldClass =
  'w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground';

/** Sends one portal write; returns the updated review, or the refusal code. */
async function write(
  path: string,
  method: 'PUT' | 'POST',
  body: unknown
): Promise<{ review: PortalReviewDto } | { code: string }> {
  try {
    const response = await fetch(`${API}/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const answer = (await response.json()) as PortalReviewDto & {
      code?: string;
    };
    return response.ok ? { review: answer } : { code: answer.code ?? 'FAILED' };
  } catch {
    return { code: 'FAILED' };
  }
}

function ReviewRow({
  review,
  onChange,
}: {
  review: PortalReviewDto;
  onChange: (next: PortalReviewDto) => void;
}): React.ReactElement {
  const { t, language } = useLocale();
  const [reply, setReply] = useState(review.replyBody ?? '');
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<ReviewReason>('PERSONAL_DATA');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reasons: Array<[ReviewReason, string]> = [
    ['PERSONAL_DATA', t('reseller.reviews.reason_personal', 'Personal data')],
    ['ABUSE', t('reseller.reviews.reason_abuse', 'Abuse')],
    [
      'OFF_TOPIC',
      t('reseller.reviews.reason_off_topic', 'Not about this reseller'),
    ],
    ['FAKE', t('reseller.reviews.reason_fake', 'Provably false')],
  ];

  const run = async (
    path: string,
    method: 'PUT' | 'POST',
    body: unknown
  ): Promise<PortalReviewDto | null> => {
    setBusy(true);
    setError('');
    const result = await write(`${review.id}/${path}`, method, body);
    setBusy(false);
    if ('code' in result) {
      setError(
        result.code === 'REPLY_HAS_CONTACT'
          ? t(
              'reseller.reviews.reply_has_contact',
              'Replies cannot contain links, phone numbers, e-mail addresses or chat handles.'
            )
          : t(
              'reseller.reviews.error',
              'Something went wrong. Please try again.'
            )
      );
      return null;
    }
    onChange(result.review);
    return result.review;
  };

  const saveReply = async (body: string | null): Promise<void> => {
    const next = await run('reply', 'PUT', { body });
    if (next) setReply(next.replyBody ?? '');
  };

  const report = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const next = await run('report', 'POST', {
      reason,
      note: note.trim() || null,
    });
    if (next) setReporting(false);
  };

  const replyId = `reply-${review.id}`;
  return (
    <li className="space-y-3 rounded-lg border bg-card p-4 text-sm text-card-foreground">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars rating={review.rating} />
        <span className="font-medium" dir="auto">
          {review.authorDisplay ??
            t('reseller.reviews.member', 'DavinTrade member')}
        </span>
        {review.authorCountry ? (
          <span className="text-muted-foreground">
            <span aria-hidden="true">{flagEmoji(review.authorCountry)} </span>
            {countryName(review.authorCountry, language)}
          </span>
        ) : null}
        <span className="text-muted-foreground" dir="ltr">
          {review.month}
        </span>
        <span className="rounded-full border px-2 py-0.5 text-xs">
          {review.activated
            ? t('reseller.reviews.activated', 'Activated')
            : t('reseller.reviews.not_activated', 'Not activated')}
        </span>
      </div>
      {review.body ? (
        <p className="whitespace-pre-line break-words" dir="auto">
          {review.body}
        </p>
      ) : null}

      <div className="space-y-2">
        <label htmlFor={replyId} className="block font-medium">
          {t('reseller.reviews.reply_label', 'Reply')}
        </label>
        <textarea
          id={replyId}
          dir="auto"
          rows={2}
          maxLength={500}
          className={fieldClass}
          value={reply}
          onChange={(event) => setReply(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={busy || reply.trim() === ''}
            onClick={() => void saveReply(reply)}
          >
            {t('reseller.reviews.save_reply', 'Save reply')}
          </Button>
          {review.replyBody ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void saveReply(null)}
            >
              {t('reseller.reviews.remove_reply', 'Remove reply')}
            </Button>
          ) : null}
          {!review.reported && !reporting ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setReporting(true)}
            >
              {t('reseller.reviews.report', 'Report')}
            </Button>
          ) : null}
        </div>
      </div>

      {review.reported ? (
        <p role="status" className="font-medium">
          {t('reseller.reviews.reported', 'Reported, being checked')}
        </p>
      ) : reporting ? (
        <form
          onSubmit={(event) => void report(event)}
          className="space-y-2 border-t pt-3"
        >
          <label className="block space-y-1">
            <span>{t('reseller.reviews.reason', 'Reason')}</span>
            <select
              className={fieldClass}
              value={reason}
              onChange={(event) =>
                setReason(event.target.value as ReviewReason)
              }
            >
              {reasons.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span>{t('redeem.report.note', 'Anything else (optional)')}</span>
            <textarea
              rows={2}
              maxLength={500}
              className={fieldClass}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            {t('redeem.report.submit', 'Send report')}
          </Button>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </li>
  );
}

export function ReviewsTab(): React.ReactElement {
  const { t } = useLocale();
  const [data, setData] = useState<ReviewList | null>(null);
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (at: number): Promise<void> => {
    try {
      const response = await fetch(`${API}?page=${at}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      setData((await response.json()) as ReviewList);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  if (failed) {
    return (
      <p role="alert" className="text-destructive">
        {t('reseller.reviews.error', 'Something went wrong. Please try again.')}
      </p>
    );
  }
  if (!data) {
    return (
      <p className="text-muted-foreground">
        {t('reseller.loading', 'Loading your dashboard...')}
      </p>
    );
  }

  const summary =
    data.ratingAverage !== null
      ? t(
          'reseller.reviews.rating_summary',
          'Rating {average}/5 · Reviews: {count}'
        )
          .replace('{average}', String(data.ratingAverage))
          .replace('{count}', String(data.ratingCount))
      : data.ratingCount > 0
        ? t('reseller.reviews.count', 'Reviews: {count}').replace(
            '{count}',
            String(data.ratingCount)
          )
        : null;

  const update = (next: PortalReviewDto): void =>
    setData({
      ...data,
      reviews: data.reviews.map((r) => (r.id === next.id ? next : r)),
    });

  return (
    <section className="space-y-4" data-testid="reseller-reviews">
      {summary ? (
        <div className="rounded-lg border p-4">
          <p className="text-sm text-muted-foreground">
            {t('reseller.reviews.your_rating', 'Your rating')}
          </p>
          <p className="text-lg font-semibold">{summary}</p>
        </div>
      ) : null}
      {data.reviews.length === 0 ? (
        <p>{t('reseller.reviews.none', 'No reviews yet')}</p>
      ) : (
        <ul className="space-y-3">
          {data.reviews.map((review) => (
            <ReviewRow key={review.id} review={review} onChange={update} />
          ))}
        </ul>
      )}
      {data.totalPages > 1 ? (
        <nav
          aria-label={t('reseller.directory.pages', 'Pages')}
          className="flex items-center justify-between gap-3"
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={data.page <= 1}
            onClick={() => setPage(data.page - 1)}
          >
            {t('reseller.directory.prev', 'Previous')}
          </Button>
          <span className="text-sm text-muted-foreground" dir="ltr">
            {data.page} / {data.totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={data.page >= data.totalPages}
            onClick={() => setPage(data.page + 1)}
          >
            {t('reseller.directory.next', 'Next')}
          </Button>
        </nav>
      ) : null}
    </section>
  );
}
