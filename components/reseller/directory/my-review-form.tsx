'use client';

/**
 * The customer's own review on a partner's reviews page: writing, editing and deleting it, or why
 * they cannot yet. It asks the server what is allowed; a signed-out visitor is asked to sign in and
 * nothing shows while reviews are off.
 *
 * @module components/reseller/directory/my-review-form
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import type { MyReviewDto, MyReviewState } from '@/lib/reseller/reviews';

const MINE = '/api/reseller/reviews/mine';
const COMMENT_MIN = 10;
const COMMENT_MAX = 500;
const STARS = [1, 2, 3, 4, 5];

type Loaded = MyReviewState | 'SIGNED_OUT' | null;

export function MyReviewForm({
  handle,
  listed,
}: {
  handle: string;
  /** false while the reseller is not an authorized, listed partner. */
  listed: boolean;
}): React.ReactElement | null {
  const { t, formatDateTime } = useLocale();
  const router = useRouter();
  const [state, setState] = useState<Loaded>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const show = useCallback((review: MyReviewDto | null) => {
    setRating(review?.rating ?? null);
    setComment(review?.body ?? '');
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(
          `${MINE}?handle=${encodeURIComponent(handle)}`,
          { cache: 'no-store' }
        );
        if (!alive) return;
        if (response.status === 401) {
          setState('SIGNED_OUT');
          return;
        }
        if (!response.ok) return;
        const body = (await response.json()) as MyReviewState;
        if (!alive) return;
        setState(body);
        show(body.review);
      } catch {
        // nothing to show
      }
    })();
    return () => {
      alive = false;
    };
  }, [handle, show]);

  if (state === null) return null;

  if (state === 'SIGNED_OUT') {
    const back = encodeURIComponent(`/reseller/directory/${handle}`);
    return (
      <p className="rounded-lg border p-4 text-sm">
        <Link href={`/login?callbackUrl=${back}`} className="underline">
          {t(
            'reseller.reviews.sign_in',
            'Used a code from this reseller? Sign in to rate them.'
          )}
        </Link>
      </p>
    );
  }

  const { review } = state;
  const commentNeeded = rating !== null && rating <= 3;
  const needText = t(
    'reseller.reviews.comment_hint',
    'Tell other buyers why, in at least 10 characters.'
  );

  const failure = (status: number): string =>
    status === 429
      ? t('reseller.reviews.error_rate', 'Too many tries. Please wait a while.')
      : t('reseller.reviews.error', 'Something went wrong. Please try again.');

  async function send(
    method: 'PUT' | 'DELETE',
    after: (body: MyReviewDto) => void
  ): Promise<void> {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const response = await fetch(
        method === 'PUT'
          ? MINE
          : `${MINE}?handle=${encodeURIComponent(handle)}`,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          ...(method === 'PUT' && {
            body: JSON.stringify({
              handle,
              rating,
              body: comment.trim() === '' ? null : comment,
            }),
          }),
        }
      );
      if (!response.ok) {
        setError(failure(response.status));
        return;
      }
      after((await response.json()) as MyReviewDto);
      router.refresh();
    } catch {
      setError(failure(0));
    } finally {
      setBusy(false);
    }
  }

  const publish = (event: React.FormEvent): void => {
    event.preventDefault();
    if (rating === null) return;
    if (commentNeeded && [...comment.trim()].length < COMMENT_MIN) {
      setError(needText);
      return;
    }
    void send('PUT', (mine) => {
      setState({ ...state, review: mine });
      show(mine);
      setSaved(true);
    });
  };

  const remove = (): void => {
    const question = t(
      'reseller.reviews.delete_confirm',
      'Delete your review? This cannot be undone.'
    );
    if (!window.confirm(question)) return;
    void send('DELETE', () => {
      setState({ ...state, review: null });
      show(null);
    });
  };

  const deleteButton = review ? (
    <Button type="button" variant="outline" disabled={busy} onClick={remove}>
      {t('reseller.reviews.delete', 'Delete my review')}
    </Button>
  ) : null;

  const reason = (): string => {
    if (state.allowed) return '';
    if (state.reason === 'NOT_A_BUYER') {
      return t(
        'reseller.reviews.not_a_buyer',
        'Only customers who used a code from this reseller can rate them.'
      );
    }
    return state.openFrom
      ? t(
          'reseller.reviews.too_early_time',
          'You can rate this reseller once your PRO pass is active, or if your reseller has not paid by {time}.'
        ).replace('{time}', formatDateTime(state.openFrom))
      : t(
          'reseller.reviews.too_early_checking',
          "You can rate this reseller after your reseller's payment is checked."
        );
  };

  return (
    <section
      aria-labelledby="my-review-title"
      className="space-y-3 rounded-lg border p-4 text-sm"
    >
      <h2 id="my-review-title" className="text-base font-semibold">
        {t('reseller.reviews.rate_title', 'Rate this reseller')}
      </h2>

      {review?.status === 'HELD' ? (
        <p role="status" className="font-medium">
          {t('reseller.reviews.held', 'Your review is waiting for our check.')}
        </p>
      ) : null}
      {review?.status === 'HIDDEN' ? (
        <p role="status" className="font-medium">
          {t(
            'reseller.reviews.hidden',
            'This review was removed from the directory.'
          )}
        </p>
      ) : null}
      {saved && review?.status === 'PUBLISHED' ? (
        <p role="status" className="font-medium">
          {t('reseller.reviews.published', 'Your review is published.')}
        </p>
      ) : null}

      {!state.allowed ? (
        <>
          <p>{reason()}</p>
          {deleteButton}
        </>
      ) : (
        <form onSubmit={publish} className="space-y-3" noValidate>
          {state.held ? (
            <p>
              {t(
                'reseller.reviews.held_basis',
                'Your code from this reseller could not be used, so you can give up to 3 stars. We check your review before it is published.'
              )}
            </p>
          ) : state.maxStars === 3 ? (
            <p>
              {t(
                'reseller.reviews.capped',
                'Your PRO pass is not active, so you can give up to 3 stars. You can change this after activation.'
              )}
            </p>
          ) : null}
          {!listed ? (
            <p>
              {t(
                'reseller.reviews.not_listed',
                'Your review will appear only while this reseller is an authorized, listed partner.'
              )}
            </p>
          ) : null}

          <fieldset className="space-y-1">
            <legend className="font-medium">
              {t('reseller.reviews.your_rating', 'Your rating')}
            </legend>
            <div className="inline-flex gap-1" dir="ltr">
              {STARS.map((n) => (
                <label
                  key={n}
                  className={`cursor-pointer rounded px-1 text-2xl has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
                    rating !== null && n <= rating
                      ? 'text-amber-500'
                      : 'text-muted-foreground/40'
                  } ${n > state.maxStars ? 'cursor-not-allowed opacity-40' : ''}`}
                >
                  <input
                    type="radio"
                    name="rating"
                    value={n}
                    checked={rating === n}
                    disabled={n > state.maxStars}
                    onChange={() => setRating(n)}
                    className="sr-only"
                  />
                  <span aria-hidden="true">★</span>
                  <span className="sr-only">
                    {t(
                      'reseller.reviews.stars_of',
                      '{rating} out of 5 stars'
                    ).replace('{rating}', String(n))}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="space-y-1">
            <label htmlFor="my-review-comment" className="block font-medium">
              {commentNeeded
                ? t('reseller.reviews.comment_required', 'Comment (required)')
                : t('reseller.reviews.comment_optional', 'Comment (optional)')}
            </label>
            {commentNeeded ? (
              <p id="my-review-hint" className="text-muted-foreground">
                {needText}
              </p>
            ) : null}
            <textarea
              id="my-review-comment"
              dir="auto"
              rows={4}
              maxLength={COMMENT_MAX}
              required={commentNeeded}
              aria-describedby={commentNeeded ? 'my-review-hint' : undefined}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-foreground"
            />
          </div>

          <p className="text-xs text-muted-foreground">
            {t(
              'reseller.reviews.public_notice',
              'Your rating, comment, shortened name, country and the month are public. The reseller can read and reply.'
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || rating === null}>
              {t('reseller.reviews.publish', 'Publish review')}
            </Button>
            {deleteButton}
          </div>
        </form>
      )}

      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
