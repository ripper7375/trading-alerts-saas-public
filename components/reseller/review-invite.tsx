'use client';

/**
 * "Rate your reseller" inside a redeem answer (D23): after a pass, on a cancelled claim, and after a
 * genuine code that did not work. The server decides whether to offer it.
 *
 * @module components/reseller/review-invite
 */

import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

export interface ReviewInviteData {
  partnerHandle: string;
  /** true = the review rests on a failed code and will be checked first. */
  held: boolean;
}

export function ReviewInvite({
  review,
}: {
  review: ReviewInviteData;
}): React.ReactElement {
  const { t } = useLocale();
  const text = review.held
    ? t(
        'reseller.reviews.invite_held',
        'Did you buy this code from @{handle}? Give up to 3 stars and say what happened. We check it before it is published.'
      )
    : t(
        'reseller.reviews.prompt',
        'How was your reseller @{handle}? Rate them to help other buyers.'
      );
  return (
    <div
      data-testid="review-invite"
      className="space-y-3 rounded-lg border border-border bg-card p-4 text-sm text-foreground"
    >
      <p>{text.replace('{handle}', review.partnerHandle)}</p>
      <Button asChild variant="outline">
        <Link href={`/reseller/directory/${review.partnerHandle}`}>
          {t('reseller.reviews.rate', 'Rate')}
        </Link>
      </Button>
    </div>
  );
}
