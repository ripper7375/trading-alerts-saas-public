'use client';

import Link from 'next/link';

import { useLocale } from '@/lib/context/locale-context';
import type { DirectoryPage } from '@/lib/reseller/directory';

import { DirectoryCard, countryName, flagEmoji } from './directory-card';

interface SearchInput {
  q: string;
  country: string;
  sort?: 'handle' | 'rating';
}

/** `appealDays`: set while a code that does not work can be appealed to DavinTrade. */
type ViewProps = { appealDays?: number | null } & (
  | { state: 'disabled' }
  | {
      state: 'invalid';
      countries: string[];
      input: SearchInput;
      reviews?: boolean;
    }
  | {
      state: 'ready';
      countries: string[];
      input: SearchInput;
      result: DirectoryPage;
      reviews?: boolean;
    }
);

/** Where "report a dispute" goes: the public Support Centre. */
export const SUPPORT_CENTRE_PATH = '/help';

/** `?country=..&q=..&page=..` for a page link: only what is set, so the URL stays shareable. */
export function directoryHref(input: SearchInput, page: number): string {
  const params = new URLSearchParams();
  if (input.country) params.set('country', input.country);
  if (input.q) params.set('q', input.q);
  if (input.sort === 'rating') params.set('sort', 'rating');
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `/reseller/directory?${query}` : '/reseller/directory';
}

/**
 * The buyer-protection and PDPA notice. Always rendered, in every state, above the search: it is
 * the reason the page exists. The PDPA wording needs a Thai lawyer's sign-off (see the handoff).
 */
function BuyerNotice({
  appealDays,
}: {
  appealDays: number | null;
}): React.ReactElement {
  const { t, language } = useLocale();
  return (
    <aside
      aria-labelledby="directory-notice-title"
      className="space-y-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <h2 id="directory-notice-title" className="text-base font-semibold">
        {t('reseller.directory.notice_title', 'Buyer protection')}
      </h2>
      <p>
        {t(
          'reseller.directory.notice_redeem',
          'Real DavinTrade PRO passes only activate at davintrade.app/redeem. DavinTrade never asks you to pay an unverified account.'
        )}
      </p>
      {appealDays === null ? null : (
        <p>
          {t(
            'reseller.directory.notice_code',
            'If the code you bought does not work at davintrade.app/redeem, ask your reseller for a new one. If you still have no working code by the appeal date shown there, you can appeal to DavinTrade on that page with your payment slip. DavinTrade reviews each appeal and may give you a {days}-day PRO code or reject it. We do not promise a refund.'
          ).replace(
            '{days}',
            new Intl.NumberFormat(language).format(appealDays)
          )}
        </p>
      )}
      <p>
        {t(
          'reseller.directory.notice_dispute',
          'If you suspect fraud or cannot reach an authorized reseller, save your payment slip and chat logs, contact our Support Centre to report the dispute, and file a report with local law enforcement.'
        )}
      </p>
      <p>
        <strong>
          {t('reseller.directory.pdpa_label', 'Privacy / PDPA Notice:')}
        </strong>{' '}
        {t(
          'reseller.directory.pdpa_body',
          "DavinTrade holds verified KYC records for all authorized partners and cooperates with official police reports, subpoenas, and court orders. We do not send a partner's private ID or address directly to individuals by email or chat."
        )}
      </p>
      <p>
        <Link href={SUPPORT_CENTRE_PATH} className="font-medium underline">
          {t(
            'reseller.directory.support_link',
            'Contact the Support Centre / report a dispute'
          )}
        </Link>
      </p>
    </aside>
  );
}

function SearchForm({
  countries,
  input,
  reviews,
}: {
  countries: string[];
  input: SearchInput;
  reviews: boolean;
}): React.ReactElement {
  const { t, language } = useLocale();
  // A country in the URL that has no listed partner still stays selectable, so a shared link
  // never silently shows "All countries".
  const options =
    input.country && !countries.includes(input.country)
      ? [...countries, input.country].sort()
      : countries;

  return (
    <form
      method="get"
      action="/reseller/directory"
      role="search"
      className={`grid grid-cols-1 gap-3 sm:items-end ${
        reviews
          ? 'sm:grid-cols-[1fr_auto_auto_auto]'
          : 'sm:grid-cols-[1fr_auto_auto]'
      }`}
    >
      <div className="space-y-1">
        <label htmlFor="directory-q" className="block text-sm font-medium">
          {t('reseller.directory.search_label', 'Handle or channel name')}
        </label>
        <input
          id="directory-q"
          name="q"
          type="search"
          dir="auto"
          maxLength={64}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={input.q}
          placeholder={t(
            'reseller.directory.search_placeholder',
            '@handle or channel name'
          )}
          className="h-10 w-full rounded-md border bg-background px-3 text-sm"
        />
      </div>
      <div className="space-y-1">
        <label
          htmlFor="directory-country"
          className="block text-sm font-medium"
        >
          {t('reseller.directory.country_label', 'Country')}
        </label>
        <select
          id="directory-country"
          name="country"
          defaultValue={input.country}
          className="h-10 w-full rounded-md border bg-background px-3 text-sm sm:w-56"
        >
          <option value="">
            {t('reseller.directory.country_all', 'All countries')}
          </option>
          {options.map((code) => (
            <option key={code} value={code}>
              {flagEmoji(code)} {countryName(code, language)} ({code})
            </option>
          ))}
        </select>
      </div>
      {reviews ? (
        <div className="space-y-1">
          <label htmlFor="directory-sort" className="block text-sm font-medium">
            {t('reseller.reviews.sort_by', 'Sort by')}
          </label>
          <select
            id="directory-sort"
            name="sort"
            defaultValue={input.sort ?? 'handle'}
            className="h-10 w-full rounded-md border bg-background px-3 text-sm sm:w-32"
          >
            <option value="handle">
              {t('reseller.reviews.sort_name', 'Name')}
            </option>
            <option value="rating">
              {t('reseller.reviews.sort_rating', 'Rating')}
            </option>
          </select>
        </div>
      ) : null}
      <button
        type="submit"
        className="h-10 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        {t('reseller.directory.search_button', 'Check')}
      </button>
    </form>
  );
}

function Pagination({
  result,
  input,
}: {
  result: DirectoryPage;
  input: SearchInput;
}): React.ReactElement | null {
  const { t } = useLocale();
  if (result.totalPages <= 1) return null;
  const linkClass = 'rounded-md border px-3 py-1.5 text-sm hover:bg-muted';
  return (
    <nav
      aria-label={t('reseller.directory.pages', 'Pages')}
      className="flex items-center justify-between gap-3"
    >
      {result.page > 1 ? (
        <Link
          href={directoryHref(input, result.page - 1)}
          rel="prev"
          className={linkClass}
        >
          {t('reseller.directory.prev', 'Previous')}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-sm text-muted-foreground" dir="ltr">
        {result.page} / {result.totalPages}
      </span>
      {result.page < result.totalPages ? (
        <Link
          href={directoryHref(input, result.page + 1)}
          rel="next"
          className={linkClass}
        >
          {t('reseller.directory.next', 'Next')}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export function DirectoryView(props: ViewProps): React.ReactElement {
  const { t } = useLocale();

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">
          {t('reseller.directory.title', 'Authorized Reseller Directory')}
        </h1>
        <p className="text-muted-foreground">
          {t(
            'reseller.directory.subtitle',
            'Check that a seller is an official DavinTrade reseller before you pay.'
          )}
        </p>
      </header>

      <BuyerNotice appealDays={props.appealDays ?? null} />

      {props.state === 'disabled' ? (
        <p role="status" className="rounded-lg border p-4">
          {t(
            'reseller.directory.disabled',
            'The reseller directory is not available right now.'
          )}
        </p>
      ) : (
        <>
          <SearchForm
            countries={props.countries}
            input={props.input}
            reviews={props.reviews === true}
          />

          {props.state === 'invalid' ? (
            <p role="alert" className="rounded-lg border border-red-400 p-4">
              {t(
                'reseller.directory.invalid',
                'Enter a handle or channel name using letters, digits, @, . or - only.'
              )}
            </p>
          ) : props.result.items.length === 0 ? (
            <p
              role="status"
              className="rounded-lg border-2 border-red-400 bg-red-50 p-4 font-medium text-red-950 dark:bg-red-950/40 dark:text-red-100"
            >
              {props.result.mode === 'verify'
                ? t(
                    'reseller.directory.not_found',
                    "Not found in DavinTrade's official Authorized Reseller Directory. Do NOT send payment to unverified accounts."
                  )
                : t(
                    'reseller.directory.browse_empty',
                    'No authorized resellers are listed here yet. Do NOT send payment to unverified accounts.'
                  )}
            </p>
          ) : (
            <section
              aria-label={t('reseller.directory.results', 'Results')}
              className="space-y-4"
            >
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {props.result.items.map((item) => (
                  <DirectoryCard key={item.partnerHandle} item={item} />
                ))}
              </ul>
              <Pagination result={props.result} input={props.input} />
            </section>
          )}
        </>
      )}
    </main>
  );
}
