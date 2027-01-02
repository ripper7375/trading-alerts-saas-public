import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { LocalPayment } from '@/components/remittance/local-payment';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { getSession } from '@/lib/auth/session';
import { getServerLocaleTools } from '@/lib/i18n/server-translator';
import { getRemittanceSettings } from '@/lib/remittance/config';
import {
  countryCodeFrom,
  entrySourceFrom,
  parseRemittanceContext,
  REMITTANCE_CTX_COOKIE,
} from '@/lib/remittance/context-cookie';
import {
  listRemittanceCountries,
  type RemittanceCountryListing,
} from '@/lib/remittance/countries';
import { isTransferAvailable } from '@/lib/transfer/availability';

export const metadata: Metadata = {
  title: 'DavinTrade',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

type Params = Record<string, string | string[] | undefined>;

/** The two regional-indicator letters a flag is made of; decorative, the name is beside it. */
const flagOf = (countryCode: string): string =>
  String.fromCodePoint(
    ...Array.from(countryCode, (letter) => 0x1f1a5 + letter.charCodeAt(0))
  );

const single = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const isDirectOnly = (country: RemittanceCountryListing): boolean =>
  country.countryCode === 'TH' && country.thailandRoutingMode === 'DIRECT_ONLY';

async function load() {
  try {
    const [list, settings] = await Promise.all([
      listRemittanceCountries(),
      getRemittanceSettings(),
    ]);
    return { list, settings };
  } catch (error) {
    console.error('[pay/local] cannot read local payment settings', error);
    return null;
  }
}

async function transferOpenTo(userId: string): Promise<boolean> {
  try {
    return await isTransferAvailable({ userId, headers: await headers() });
  } catch (error) {
    console.error('[pay/local] cannot check the bank transfer', error);
    return false;
  }
}

/**
 * `/pay/local` (and `/<cc>/pay/local`) -- pay for PRO by local bank or wallet transfer
 * (Remittance Agent M4b, design rev 5.3, section 3.3 steps 1 and 2).
 *
 * Public and Pixel-free. No agent is named or counted here; the account to pay into appears only on
 * the signed-in customer's own order. Thailand under `DIRECT_ONLY` uses DavinTrade's own PromptPay
 * checkout instead, and is never shown the local pass or its price.
 */
export default async function PayLocalPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}): Promise<React.ReactElement> {
  const params = await searchParams;
  const { t, language } = await getServerLocaleTools();
  const saved = parseRemittanceContext(
    (await cookies()).get(REMITTANCE_CTX_COOKIE)?.value
  );
  const requested = countryCodeFrom(single(params['country']));
  const sourceInUrl = entrySourceFrom(single(params['src']));
  const source = sourceInUrl ?? saved?.src ?? null;

  const heading = (
    <header className="mb-8">
      <h1 className="text-3xl font-bold text-foreground">
        {t('remit.title', 'Pay for PRO with a local transfer')}
      </h1>
      <p className="mt-2 text-muted-foreground">
        {t(
          'remit.intro',
          'Choose your country, then send the amount shown by bank or e-wallet transfer.'
        )}
      </p>
    </header>
  );
  const unavailable = (
    <p role="status" className="rounded-lg border bg-muted/40 p-4">
      {t(
        'remit.unavailable',
        'Local payment is not available right now. Please try again later.'
      )}
    </p>
  );
  const protection = (
    <p className="mt-8 border-t pt-4 text-sm text-muted-foreground">
      {t(
        'remit.protection',
        'DavinTrade never asks you to pay or to send a slip in a chat. Only pay the account shown on your own order on davintrade.app/pay/local.'
      )}
    </p>
  );
  const page = (content: React.ReactNode) => (
    <main className="container mx-auto max-w-3xl px-4 py-10">
      {heading}
      {content}
      {protection}
    </main>
  );

  const data = await load();
  if (!data?.list.programEnabled || data.list.countries.length === 0) {
    return page(unavailable);
  }

  const code = requested ?? saved?.country;
  const selected = data.list.countries.find(
    (country) => country.countryCode === code
  );
  const session = await getSession();
  const userId = session?.user?.id;

  const direct = selected !== undefined && isDirectOnly(selected);
  const transferOpen = direct && userId ? await transferOpenTo(userId) : false;
  // Only a country named in the address sends the visitor on: one kept in the
  // cookie must not bounce them off this page.
  if (transferOpen && requested === 'TH') redirect('/checkout/transfer');

  const regions = new Intl.DisplayNames([language], { type: 'region' });
  const nameOf = (countryCode: string) =>
    regions.of(countryCode) ?? countryCode;
  const badge = (country: RemittanceCountryListing): string => {
    if (isDirectOnly(country)) {
      return t('remit.direct_badge', 'PromptPay checkout');
    }
    if (country.availability === 'AVAILABLE') {
      return t('remit.available', 'Available');
    }
    return country.availability === 'LIMITED_HOURS'
      ? t('remit.limited', 'Limited hours')
      : t('remit.paused', 'Temporarily paused');
  };
  const countryHref = (countryCode: string) =>
    `/pay/local?country=${countryCode}${sourceInUrl ? `&src=${sourceInUrl}` : ''}`;
  const signInLinks = (countryCode: string) => {
    const query = `&country=${countryCode}${source ? `&src=${source}` : ''}`;
    // Plain links: the route sets a cookie, so it must not be prefetched.
    return (
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <a href={`/api/remittance/context?to=login${query}`}>
            {t('Sign in')}
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href={`/api/remittance/context?to=register${query}`}>
            {t('Create an account')}
          </a>
        </Button>
      </div>
    );
  };

  const directPanel = () => (
    <>
      <p>
        {t(
          'remit.th_notice',
          'In Thailand you pay DavinTrade directly by PromptPay, with 4-month or yearly plans.'
        )}
      </p>
      {!userId ? (
        signInLinks('TH')
      ) : transferOpen ? (
        <Button asChild>
          <Link href="/checkout/transfer">
            {t('remit.th_continue', 'Continue to PromptPay checkout')}
          </Link>
        </Button>
      ) : (
        <p role="status" className="rounded-lg border bg-muted/40 p-4">
          {t(
            'remit.th_unavailable',
            'Direct PromptPay checkout is not available for this account or location.'
          )}
        </p>
      )}
    </>
  );

  const salePanel = (country: RemittanceCountryListing) => {
    const price = data.settings.monthlyRetailPriceUsd.value;
    const days = data.settings.planDurationDays.value;
    if (price === null || days === null) return unavailable;
    const hours = new Intl.NumberFormat(language, {
      maximumFractionDigits: 1,
    }).format(country.confirmationSlaSeconds / 3600);
    return (
      <>
        <div>
          <p className="text-lg font-semibold text-foreground">
            {t('remit.pass_summary', 'PRO pass for {days} days: {price}')
              .replace('{days}', String(days))
              .replace(
                '{price}',
                new Intl.NumberFormat(language, {
                  style: 'currency',
                  currency: 'USD',
                }).format(price)
              )}
          </p>
          <p className="text-sm text-muted-foreground">
            {t(
              'remit.no_auto_renew',
              'One payment. It does not renew by itself.'
            )}{' '}
            {t(
              'remit.confirm_time',
              'Usually confirmed within {hours} hours of opening time.'
            ).replace('{hours}', hours)}
          </p>
        </div>
        {userId ? (
          <LocalPayment
            countryCode={country.countryCode}
            entrySource={source ?? 'WEB'}
          />
        ) : (
          <>
            <p>
              {t('remit.sign_in_hint', 'Sign in to get your payment details.')}
            </p>
            {signInLinks(country.countryCode)}
          </>
        )}
      </>
    );
  };

  return page(
    <>
      <nav aria-label={t('remit.choose_country', 'Choose your country')}>
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          {t('remit.choose_country', 'Choose your country')}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.list.countries.map((country) => (
            <li key={country.countryCode}>
              <Link
                href={countryHref(country.countryCode)}
                aria-current={country === selected ? 'true' : undefined}
                className="block h-full rounded-lg border p-4 hover:bg-muted/40 aria-[current=true]:border-primary aria-[current=true]:ring-1 aria-[current=true]:ring-primary"
              >
                <span className="font-semibold text-foreground">
                  <span aria-hidden="true">{flagOf(country.countryCode)} </span>
                  {nameOf(country.countryCode)}
                </span>
                <span className="block text-sm text-muted-foreground">
                  {[country.currencyCode, ...country.rails].join(' · ')}
                </span>
                <span className="mt-1 block text-sm">{badge(country)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {selected ? (
        <Card className="mt-6">
          <CardContent className="space-y-4 p-6">
            <h2 className="text-xl font-semibold text-foreground">
              {nameOf(selected.countryCode)}
            </h2>
            {isDirectOnly(selected) ? directPanel() : salePanel(selected)}
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
