'use client';

import Link from 'next/link';

import { useLocale } from '@/lib/context/locale-context';
import type { DirectoryItem } from '@/lib/reseller/directory';
import type { PublicReviewDto } from '@/lib/reseller/reviews';

import { DirectoryCard, countryName, flagEmoji } from './directory-card';
import { MyReviewForm } from './my-review-form';

export interface ReviewsViewProps {
  handle: string;
  /** null: no partner by that handle. */
  item: DirectoryItem | null;
  reviews: PublicReviewDto[];
  page: number;
  totalPages: number;
  reviewsOn: boolean;
}

/** Five stars, `rating` of them filled; a screen reader gets the number. */
export function Stars({ rating }: { rating: number }): React.ReactElement {
  const { t } = useLocale();
  return (
    <span
      role="img"
      aria-label={t(
        'reseller.reviews.stars_of',
        '{rating} out of 5 stars'
      ).replace('{rating}', String(rating))}
      className="text-amber-500"
      dir="ltr"
    >
      {'★'.repeat(rating)}
      <span className="text-muted-foreground/40">{'★'.repeat(5 - rating)}</span>
    </span>
  );
}

function ReviewItem({
  review,
}: {
  review: PublicReviewDto;
}): React.ReactElement {
  const { t, language } = useLocale();
  return (
    <li className="space-y-2 rounded-lg border bg-card p-4 text-sm text-card-foreground">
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
      {review.replyBody ? (
        <div className="rounded-md bg-muted p-3">
          <p className="text-xs font-semibold">
            {t('reseller.reviews.reply', "Reseller's reply")}
          </p>
          <p className="whitespace-pre-line break-words" dir="auto">
            {review.replyBody}
          </p>
        </div>
      ) : null}
    </li>
  );
}

function ReviewPages({
  handle,
  page,
  totalPages,
}: {
  handle: string;
  page: number;
  totalPages: number;
}): React.ReactElement | null {
  const { t } = useLocale();
  if (totalPages <= 1) return null;
  const href = (n: number): string =>
    n > 1
      ? `/reseller/directory/${handle}?page=${n}`
      : `/reseller/directory/${handle}`;
  const linkClass = 'rounded-md border px-3 py-1.5 text-sm hover:bg-muted';
  return (
    <nav
      aria-label={t('reseller.directory.pages', 'Pages')}
      className="flex items-center justify-between gap-3"
    >
      {page > 1 ? (
        <Link href={href(page - 1)} rel="prev" className={linkClass}>
          {t('reseller.directory.prev', 'Previous')}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-sm text-muted-foreground" dir="ltr">
        {page} / {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={href(page + 1)} rel="next" className={linkClass}>
          {t('reseller.directory.next', 'Next')}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/**
 * One partner's reviews page. The list and its rules appear only when the card carries a rating,
 * which the server sets for a verified, listed partner while reviews are on; any other partner gets
 * the directory's own warning card.
 */
export function ReviewsView({
  handle,
  item,
  reviews,
  page,
  totalPages,
  reviewsOn,
}: ReviewsViewProps): React.ReactElement {
  const { t } = useLocale();
  const listed = item?.ratingCount !== undefined;

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <header className="space-y-2">
        <Link
          href="/reseller/directory"
          className="text-sm text-primary underline"
        >
          {t('reseller.reviews.back', 'Back to the directory')}
        </Link>
        <h1 className="text-2xl font-semibold">
          {t('reseller.reviews.heading', 'Customer reviews')}
        </h1>
      </header>

      {item === null ? (
        <p
          role="status"
          className="rounded-lg border-2 border-red-400 bg-red-50 p-4 font-medium text-red-950 dark:bg-red-950/40 dark:text-red-100"
        >
          {t(
            'reseller.directory.not_found',
            "Not found in DavinTrade's official Authorized Reseller Directory. Do NOT send payment to unverified accounts."
          )}
        </p>
      ) : (
        <ul className="space-y-4">
          <DirectoryCard item={item} linkToReviews={false} />
        </ul>
      )}

      {/* In every status, so a customer of a suspended reseller can still write (D13). */}
      {item !== null && reviewsOn ? (
        <MyReviewForm handle={handle} listed={listed} />
      ) : null}

      {listed ? (
        <section
          aria-label={t('reseller.reviews.heading', 'Customer reviews')}
          className="space-y-4"
          data-handle={handle}
        >
          <p className="rounded-lg border p-3 text-sm text-muted-foreground">
            {t(
              'reseller.reviews.rules',
              "Review rules: write about your own purchase. A rating of 1 to 3 stars needs a comment. Do not include phone numbers, links or other people's details. We remove a review only for personal data, abuse, unrelated content or proven fakery, never because it is negative. To ask us to remove one, e-mail support@davintrade.app."
            )}
          </p>
          {reviews.length === 0 ? (
            <p className="text-sm">
              {t('reseller.reviews.none', 'No reviews yet')}
            </p>
          ) : (
            <ul className="space-y-3">
              {reviews.map((review, index) => (
                <ReviewItem key={`${page}-${index}`} review={review} />
              ))}
            </ul>
          )}
          <ReviewPages handle={handle} page={page} totalPages={totalPages} />
        </section>
      ) : null}
    </main>
  );
}
