import type { Metadata } from 'next';

import { DirectoryView } from '@/components/reseller/directory/directory-view';
import { ReviewsView } from '@/components/reseller/directory/reviews-view';
import {
  isResellerProgramEnabled,
  isResellerReviewsEnabled,
} from '@/lib/reseller/config';
import { getPublicReviewPage } from '@/lib/reseller/reviews';

// As the directory itself: a buyer's check, not a search-engine page about a named person.
export const metadata: Metadata = {
  title: 'Reseller reviews',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** `/reseller/directory/<handle>`: one partner's card and published reviews. Public (D16). */
export default async function ResellerReviewsPage({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.ReactElement> {
  if (!(await isResellerProgramEnabled())) {
    return <DirectoryView state="disabled" />;
  }

  const { handle } = await params;
  const raw = (await searchParams)['page'];
  const page = Number(Array.isArray(raw) ? raw[0] : raw) || 1;

  const data = await getPublicReviewPage(handle, page);
  return (
    <ReviewsView
      handle={data.item?.partnerHandle ?? handle}
      item={data.item}
      reviews={data.reviews}
      page={data.page}
      totalPages={data.totalPages}
      reviewsOn={await isResellerReviewsEnabled()}
    />
  );
}
