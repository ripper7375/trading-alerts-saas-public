/**
 * @jest-environment node
 */
/**
 * What crawlers and AI assistants are told: robots.txt, sitemap.xml, llms.txt
 * and the guide's structured data.
 */
import fs from 'fs';
import path from 'path';

import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { seedPublicConfig } from '@/lib/billing/public-config';
import { buildGuide, type GuideFacts } from '@/lib/seo/guide-content';
import { getGuideFacts } from '@/lib/seo/guide-facts';
import { buildLlmsTxt } from '@/lib/seo/llms-txt';
import { CRAWL_DISALLOW, SITE_URL, publicPages } from '@/lib/seo/site';
import {
  guideStructuredData,
  serializeJsonLd,
} from '@/lib/seo/structured-data';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/billing/public-config', () => ({
  seedPublicConfig: jest.fn(),
}));

const mockSeed = seedPublicConfig as jest.Mock;

const FACTS: GuideFacts = {
  maxAlerts: 77,
  plans: [{ id: 'yearly', price: 'US$999.00' }],
  thaiTrialDays: null,
  aiAnalystPending: true,
};

/** Robots rules as crawlers read them: prefix match, `$` anchors the end. */
const isDisallowed = (url: string): boolean =>
  CRAWL_DISALLOW.some((rule) =>
    rule.endsWith('$') ? url === rule.slice(0, -1) : url.startsWith(rule)
  );

describe('robots.txt', () => {
  it('names the sitemap on the canonical host and allows every crawler', () => {
    const { rules, sitemap: sitemapUrl } = robots();

    expect(sitemapUrl).toBe(`${SITE_URL}/sitemap.xml`);
    expect(rules).toMatchObject({ userAgent: '*', allow: '/' });
  });

  it('closes the signed-in areas only', () => {
    for (const url of ['/terminal', '/free', '/admin/users', '/api/alerts']) {
      expect(isDisallowed(url)).toBe(true);
    }
    // Remittance Agent M4b: the agent area is closed, the public payment page is not.
    expect(isDisallowed('/remittance/agent')).toBe(true);
    expect(isDisallowed('/pay/local')).toBe(false);
    // the ad landing page and the public reseller page stay reachable
    for (const url of ['/terminal-ads', '/reseller', '/pricing']) {
      expect(isDisallowed(url)).toBe(false);
    }
  });
});

describe('sitemap.xml', () => {
  it('lists only open pages that exist', () => {
    for (const { path: route } of publicPages()) {
      expect(isDisallowed(route)).toBe(false);
      const file = path.join(
        process.cwd(),
        'app/(marketing)',
        route === '/' ? '' : route,
        'page.tsx'
      );
      expect(fs.existsSync(file)).toBe(true);
    }
    expect(sitemap().map((entry) => entry.url)).toContain(
      `${SITE_URL}/what-is-davintrade`
    );
  });
});

describe('llms.txt', () => {
  it('answers the visitor questions and links the pages', () => {
    const text = buildLlmsTxt(FACTS);

    expect(text.startsWith('# DavinTrade\n\n> ')).toBe(true);
    for (const question of [
      'What is DavinTrade and what makes it stand out?',
      'Who is DavinTrade for?',
      'What are the main features?',
      'Why use DavinTrade?',
      'How do I get started?',
    ]) {
      expect(text).toContain(`## ${question}`);
    }
    expect(text).toContain('Up to 77 price and line alerts');
    expect(text).toContain('PRO Annual: US$999.00 per year');
    expect(text).toContain(`(${SITE_URL}/register)`);
    expect(text).toContain('AI Analyst is not available yet');
    expect(text).not.toMatch(/\{(price|count|days)\}/);
  });

  it('claims nothing the product does not do', () => {
    const text = buildLlmsTxt(FACTS);

    for (const claim of [/94\.8/, /confluence/i, /multi-model/i, /24\/7/]) {
      expect(text).not.toMatch(claim);
    }
  });

  it('drops the trial and the AI answer with their switches', () => {
    expect(buildLlmsTxt(FACTS)).not.toContain('free PRO trial');

    const text = buildLlmsTxt({
      ...FACTS,
      thaiTrialDays: 7,
      aiAnalystPending: false,
    });
    expect(text).toContain('7-day free PRO trial');
    expect(text).not.toContain('AI Analyst');
  });
});

describe('getGuideFacts', () => {
  it('writes no figure when none can be read', async () => {
    mockSeed.mockResolvedValue({
      source: 'fallback',
      publicPlans: ['four_month', 'yearly'],
    });

    const facts = await getGuideFacts('en-US');

    expect(facts).toMatchObject({
      maxAlerts: null,
      plans: [],
      thaiTrialDays: null,
    });
    expect(buildLlmsTxt(facts)).not.toMatch(/\$\d/);
  });

  it('quotes only the plans on sale', async () => {
    mockSeed.mockResolvedValue({
      source: 'live',
      publicPlans: ['yearly'],
      maxAlertsPro: 5,
      trialDays: 7,
      regularPrice: 11,
      annualPrice: 111,
      fourMonthPrice: 44,
    });

    const { plans } = await getGuideFacts('en-US');

    expect(plans).toEqual([{ id: 'yearly', price: '$111.00' }]);
  });
});

describe('structured data', () => {
  it('carries every question and cannot close its script element', () => {
    const guide = buildGuide((key, fallback) => fallback ?? key, FACTS);
    const data = guideStructuredData(guide, 'en-US');
    const graph = data['@graph'] as Array<Record<string, unknown>>;
    const faq = graph.find((node) => node['@type'] === 'FAQPage');

    expect(faq?.['mainEntity']).toHaveLength(guide.sections.length);
    expect(serializeJsonLd({ a: '</script>' })).not.toContain('<');
  });
});
