'use client';

import Link from 'next/link';
import Image from 'next/image';
import { BusinessContact } from '@/components/legal/business-contact';
import { CookieSettingsTrigger } from '@/components/consent/cookie-settings-trigger';
import { useLocale } from '@/lib/context/locale-context';
import { LEGAL_NAME, legalEntityLine } from '@/lib/legal/entity';
import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';

export function MarketingFooter() {
  const { t } = useLocale();
  // The program is advertised only while it pays or discounts (it stays usable by link)
  const { programVisible } = useAffiliateConfig();

  return (
    // while the consent banner is a bottom sheet, the page can still scroll past it (TA-T2)
    <footer className="border-t border-border bg-background pb-[var(--consent-banner-inset,0px)] text-muted-foreground md:pb-0">
      <div className="container mx-auto px-4 py-12 md:px-6">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-5">
          {/* Brand Col */}
          <div className="col-span-2 space-y-4">
            <Link href="/" className="flex items-center space-x-3">
              <div className="relative flex h-9 w-9 overflow-hidden rounded-xl border border-amber-500/40 bg-amber-500/20 p-0.5 shadow-md shadow-amber-500/20">
                <Image
                  src="/davintrade-ai-icon.png"
                  alt="DavinTrade AI"
                  width={36}
                  height={36}
                  className="h-full w-full rounded-[8px] object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </div>
              <span className="bg-gradient-to-r from-amber-600 to-amber-500 bg-clip-text text-lg font-black text-transparent dark:from-amber-400 dark:to-amber-200">
                DavinTrade AI
              </span>
            </Link>
            <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
              {t(
                'Charts and price alerts for Gold (XAUUSD) on M5 and M15. DavinTrade places no orders.'
              )}
            </p>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>
                © {new Date().getFullYear()} {LEGAL_NAME}
              </span>
              <span>•</span>
              <span>{t('All rights reserved.')}</span>
            </div>
            <div className="max-w-sm space-y-1 text-[11px] leading-relaxed text-muted-foreground">
              <p>{legalEntityLine(t)}</p>
              <p>
                {t('legal.support', 'Support')}:{' '}
                <a
                  href="mailto:support@davintrade.app"
                  className="underline underline-offset-4"
                >
                  support@davintrade.app
                </a>
              </p>
              <BusinessContact />
            </div>
          </div>

          {/* Col 1: Product */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              {t('Product')}
            </h4>
            <ul className="space-y-2 text-xs">
              <li>
                <Link
                  href="/terminal"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('PRO Terminal')}
                </Link>
              </li>
              <li>
                <Link
                  href="/econ-news"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Economic Calendar')}
                </Link>
              </li>
              <li>
                <Link
                  href="/pricing"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Pricing & Plans')}
                </Link>
              </li>
              <li>
                <Link
                  href="/status"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('System Status')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 2: Resources & Legal */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              {t('Resources')}
            </h4>
            <ul className="space-y-2 text-xs">
              <li>
                <Link
                  href="/docs"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Documentation')}
                </Link>
              </li>
              <li>
                <Link
                  href="/blog"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Insights Blog')}
                </Link>
              </li>
              <li>
                <Link
                  href="/help"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Help & Support')}
                </Link>
              </li>
              {programVisible && (
                <li>
                  <Link
                    href="/affiliate"
                    className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                  >
                    {t('Affiliate Program')}
                  </Link>
                </li>
              )}
              <li>
                <Link
                  href="/reseller"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Reseller')}
                </Link>
              </li>
              <li>
                <Link
                  href="/redeem"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Redeem')}
                </Link>
              </li>
              <li>
                <Link
                  href="/remitter"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Remitter')}
                </Link>
              </li>
              <li>
                <Link
                  href="/what-is-davintrade"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('guide.title', 'What is DavinTrade?')}
                </Link>
              </li>
              <li>
                <Link
                  href="/about"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('About Us')}
                </Link>
              </li>
              <li>
                <Link
                  href="/careers"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Careers')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Col 3: Legal */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
              {t('Legal')}
            </h4>
            <ul className="space-y-2 text-xs">
              <li>
                <Link
                  href="/privacy"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Privacy Policy')}
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Terms of Service')}
                </Link>
              </li>
              <li>
                <Link
                  href="/terms#refunds"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('legal.refunds_title', 'Refunds and Cancellation')}
                </Link>
              </li>
              <li>
                <Link
                  href="/disclaimer"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('Risk Disclaimer')}
                </Link>
              </li>
              <li>
                <Link
                  href="/about"
                  className="transition-colors hover:text-amber-600 dark:hover:text-amber-400"
                >
                  {t('About DavinTrade')}
                </Link>
              </li>
              <li>
                <CookieSettingsTrigger className="text-start transition-colors hover:text-amber-600 dark:hover:text-amber-400" />
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Disclaimer Strip */}
        <div className="mt-10 border-t border-border pt-6 text-center text-[11px] leading-relaxed text-muted-foreground">
          <p className="mx-auto mb-2 max-w-4xl font-semibold">
            {t(
              'legal.no_execution',
              'DavinTrade is not a broker. It places no orders, holds no client funds and connects to no brokerage account.'
            )}
          </p>
          <p className="mx-auto max-w-4xl">
            {t(
              'Risk Disclosure: Gold prices can be volatile, and price reference data may be delayed or inaccurate. DavinTrade provides quantitative analysis for information only. It is not investment advice, gives no buy or sell signals and promises no result.'
            )}
          </p>
        </div>
      </div>
    </footer>
  );
}
