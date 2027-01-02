/**
 * What crawlers and AI assistants are told about the public site: its canonical
 * address, the pages worth reading and the areas to leave alone. Read by
 * app/robots.ts, app/sitemap.ts, app/llms.txt and the guide page.
 *
 * @module lib/seo/site
 */

import { isCurrencyIndexEntryOpen } from '@/lib/features/currency-index-entry';

/** The apex redirects here, so every address given to a crawler uses `www`. */
export const SITE_URL = 'https://www.davintrade.app';

export const GUIDE_PATH = '/what-is-davintrade';

export interface PublicPage {
  path: string;
  /** English: llms.txt is written in English */
  title: string;
  summary: string;
  priority: number;
  /** Listed under "Optional" in llms.txt */
  optional?: boolean;
}

/**
 * The public, indexable pages with real content. Left out on purpose: /blog,
 * /academy and /careers (nothing published yet), /affiliate (not marketed in
 * Phase 1) and every page marked `noindex`. Add a page here when it has content.
 */
export function publicPages(): PublicPage[] {
  const pages: PublicPage[] = [
    {
      path: '/',
      title: 'Home',
      summary: 'Overview of DavinTrade, its features and its plans.',
      priority: 1,
    },
    {
      path: GUIDE_PATH,
      title: 'What is DavinTrade?',
      summary:
        'Short answers: what it is, who it is for, features, reasons to use it and how to start.',
      priority: 0.9,
    },
    {
      path: '/pricing',
      title: 'Pricing',
      summary: 'Current FREE and PRO plans and prices.',
      priority: 0.8,
    },
    {
      path: '/about',
      title: 'About',
      summary: 'What DavinTrade is and is not, and how it is designed.',
      priority: 0.7,
    },
    {
      path: '/docs',
      title: 'Documentation',
      summary: 'Accounts, charts, price alerts and billing.',
      priority: 0.6,
    },
    {
      path: '/help',
      title: 'Help Centre',
      summary: 'Frequently asked questions and support contact.',
      priority: 0.6,
    },
    {
      path: '/worldgoldmarket',
      title: 'World Gold Market',
      summary: 'Indicative gold prices in local units and currencies.',
      priority: 0.7,
    },
    {
      path: '/econ-news',
      title: 'Economic Calendar',
      summary: 'Macroeconomic events that can move the gold price.',
      priority: 0.6,
    },
    {
      path: '/reseller',
      title: 'Reseller Program',
      summary: 'How to apply to become an authorized reseller.',
      priority: 0.4,
      optional: true,
    },
    {
      path: '/remitter',
      title: 'Remittance Agent Program',
      summary:
        'Overview of the remittance agent program for receiving local currency payments and remitting in USD.',
      priority: 0.4,
      optional: true,
    },
    {
      path: '/disclaimer',
      title: 'Risk Disclaimer',
      summary: 'Financial risk disclosure.',
      priority: 0.3,
      optional: true,
    },
    {
      path: '/terms',
      title: 'Terms of Service',
      summary: 'Terms, refunds and cancellation.',
      priority: 0.3,
      optional: true,
    },
    {
      path: '/privacy',
      title: 'Privacy Policy',
      summary: 'What data is collected and why.',
      priority: 0.3,
      optional: true,
    },
  ];

  if (isCurrencyIndexEntryOpen()) {
    pages.push({
      path: '/xaux-vs-usdx',
      title: 'XAUX vs USDX',
      summary: 'Gold index compared with a US dollar index.',
      priority: 0.6,
    });
  }

  return pages;
}

export const absoluteUrl = (path: string): string =>
  path === '/' ? `${SITE_URL}/` : `${SITE_URL}${path}`;

/**
 * Signed-in and machine areas. `$` and a trailing `/` keep `/terminal-ads` (the
 * ad landing page, which ad review crawlers must reach) out of the rule for
 * `/terminal`, and `/reseller` out of the rules below it.
 */
export const CRAWL_DISALLOW: string[] = [
  '/api/',
  '/admin',
  '/dashboard',
  '/settings',
  '/usage',
  '/alerts',
  '/charts',
  '/notifications',
  '/checkout',
  '/terminal$',
  '/terminal/',
  '/free$',
  '/free/',
  '/pro/',
  '/offers/',
  // Remittance Agent M4b: the agent's own area. /pay/local is public.
  '/remittance/',
  '/affiliate/dashboard',
  '/affiliate/settings',
  '/reseller/dashboard',
  '/dev/',
];
