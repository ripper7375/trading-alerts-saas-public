import type { Metadata } from 'next';

import { DirectoryView } from '@/components/reseller/directory/directory-view';
import {
  getResellerSettings,
  isResellerClaimEnabled,
  isResellerProgramEnabled,
  isResellerReviewsEnabled,
} from '@/lib/reseller/config';
import {
  directoryQuerySchema,
  listDirectoryCountries,
  searchDirectory,
  type DirectoryPage,
} from '@/lib/reseller/directory';

// SEO decision (Milestone 6d): never indexed, never followed. A partner consented to a directory
// a BUYER can check, not to a search-engine profile, and a result page for `?q=` would put a
// handle next to the word "suspended" in a search index. Revisit with Thai counsel.
export const metadata: Metadata = {
  // The root layout's title template appends " | DavinTrade".
  title: 'Authorized Reseller Directory',
  robots: { index: false, follow: false },
};
// Rendered per request: the status of a partner must never be a stale cached answer.
export const dynamic = 'force-dynamic';

type SearchParams = Record<string, string | string[] | undefined>;

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * `/reseller/directory` (and `/<cc>/reseller/directory`) -- the public Authorized Reseller
 * Directory and verifier (Milestone 6d). Public and read-only: `proxy.ts` exempts exactly this
 * path from the `/reseller` login gate. The URL carries the whole search
 * (`?country=TH&q=@handle&page=2`), so Support can send a direct link.
 */
export default async function ResellerDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<React.ReactElement> {
  if (!(await isResellerProgramEnabled())) {
    return <DirectoryView state="disabled" />;
  }

  const raw = await searchParams;
  const parsed = directoryQuerySchema.safeParse({
    country: firstValue(raw['country']),
    q: firstValue(raw['q']),
    page: firstValue(raw['page']),
    pageSize: undefined,
    sort: firstValue(raw['sort']),
  });

  const countries = await listDirectoryCountries();
  const reviews = await isResellerReviewsEnabled();
  // How a code that does not work is appealed: said only while claim on redeem is on.
  const appealDays = (await isResellerClaimEnabled())
    ? ((await getResellerSettings()).settings.codeDurationDays.value as number)
    : null;
  if (!parsed.success) {
    return (
      <DirectoryView
        state="invalid"
        countries={countries}
        input={{
          q: firstValue(raw['q']) ?? '',
          country: firstValue(raw['country']) ?? '',
        }}
        reviews={reviews}
        appealDays={appealDays}
      />
    );
  }

  const result: DirectoryPage = await searchDirectory(parsed.data, new Date(), {
    reviews,
  });
  return (
    <DirectoryView
      state="ready"
      countries={countries}
      input={{
        q: parsed.data.q ?? '',
        country: parsed.data.country ?? '',
        sort: parsed.data.sort,
      }}
      result={result}
      reviews={reviews}
      appealDays={appealDays}
    />
  );
}
