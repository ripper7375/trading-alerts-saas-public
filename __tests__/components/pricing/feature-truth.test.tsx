/**
 * Feature truth (M1.0, decision Q3): the web pages claim only what the product
 * does today. No Data Export, no Priority Support, no e-mail/push/SMS alerts
 * (alerts are in-app), no Market Comments feed (Stack E is not built), no hourly
 * API limit (no request is counted per hour), and the AI Analyst only where it
 * is enabled for everybody.
 */
import { render, screen } from '@testing-library/react';

import PricingPage from '@/app/(marketing)/pricing/page';
import HelpPage from '@/app/settings/help/page';
import PrivacySettingsPage from '@/app/settings/privacy/page';
import { AlertsProUpgrade } from '@/components/alerts/alerts-pro-upgrade';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { LandingFeatures } from '@/components/landing/landing-features';
import { LandingPricing } from '@/components/landing/landing-pricing';
import { TierComparison } from '@/components/pricing/tier-comparison';
import { ProUpgradeModal } from '@/components/ui/pro-upgrade-modal';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
    formatCurrency: (usd: number) => `$${usd.toFixed(2)}`,
    currency: 'USD',
    language: 'en-US',
  }),
  // the shared dialog's close button reads this (the upgrade modal, TA-P9)
  Translated: ({ fallback }: { fallback: string }) => fallback,
}));

jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({
    discountPercent: 20,
    regularPrice: 30,
    annualPrice: 300,
    annualSavingsPercent: 17,
    calculateDiscountedPrice: (price: number) => price * 0.8,
  }),
}));

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

const FALSE_CLAIMS = [
  /data export/i,
  /priority support/i,
  /email\/push/i,
  /market comments/i,
  /rate limit/i,
  /requests\/hour/i,
  /\d+\/hour/i,
  /read-only alerts/i,
  /local payment methods/i,
];
const AI_CLAIMS = [/AI Analyst/i, /AI Token/i];

const page = (): string => document.body.textContent ?? '';

describe('TierComparison', () => {
  it('claims no feature that does not exist', () => {
    render(<TierComparison />);

    for (const claim of [...FALSE_CLAIMS, ...AI_CLAIMS]) {
      expect(page()).not.toMatch(claim);
    }
    expect(page()).toContain('In-App Alert Notifications');
    expect(page()).toContain('Alerts & multi-timeframe visualization');
  });

  it('shows the AI Analyst rows when the analyst is enabled', () => {
    render(<TierComparison aiAnalystEnabled />);

    expect(screen.getByText('Interactive AI Analyst')).toBeInTheDocument();
    expect(screen.getByText('Monthly AI Token Quota')).toBeInTheDocument();
    expect(
      screen.getByText('Interactive AI Analyst (500k Tokens/Mo)')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Read-Only AI Analyst (Chat Locked)')
    ).toBeInTheDocument();
    for (const claim of FALSE_CLAIMS) expect(page()).not.toMatch(claim);
  });
});

describe('/pricing', () => {
  const KEYS = ['REPLY_ENABLED', 'REPLY_ALLOWED_USER_IDS'] as const;
  const saved = KEYS.map((key) => [key, process.env[key]] as const);

  beforeEach(() => {
    for (const key of KEYS) delete process.env[key];
  });

  afterAll(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('hides the AI Analyst while the flag is off', () => {
    render(<PricingPage />);
    expect(page()).not.toMatch(/AI Analyst/);
  });

  it('keeps it hidden during the staging allow-list', () => {
    process.env['REPLY_ENABLED'] = 'true';
    process.env['REPLY_ALLOWED_USER_IDS'] = 'user-1';
    render(<PricingPage />);
    expect(page()).not.toMatch(/AI Analyst/);
  });

  it('shows it once the analyst is on for everybody', () => {
    process.env['REPLY_ENABLED'] = 'true';
    render(<PricingPage />);
    expect(screen.getByText('Interactive AI Analyst')).toBeInTheDocument();
  });
});

describe('landing pricing', () => {
  it('states the real alert limits', () => {
    render(<LandingPricing />);

    expect(page()).not.toContain('5 Standard Alert Rules');
    expect(page()).not.toMatch(/unlimited/i);
    expect(page()).toContain('0 Active Alerts (PRO Exclusive)');
    expect(page()).toContain('Up to 100 Price Breach Alerts');
  });

  it('names no AI feature, latency or Free multi-timeframe terminal (TA-P9)', () => {
    render(<LandingPricing />);

    for (const claim of [
      /confluence/i,
      /dual AI/i,
      /multi-model/i,
      /AI market history/i,
      /AI capabilities/i,
      /4-panel/i,
      /500\s?ms/i,
      /read-only/i,
    ]) {
      expect(page()).not.toMatch(claim);
    }
    expect(page()).toContain('Multi-Timeframe Overlay (PRO)');
  });
});

// TA-P9: alerts are not sent outside the app, Free and PRO share one market feed, and
// neither the AI Analyst nor Market Comments exists for anyone today.
describe('upgrade surfaces (TA-P9)', () => {
  const NOT_SENT = [/\bSMS\b/, /push/i, /500\s?ms/i];
  const NOT_BUILT = [/priority/i, /market comments/i, /AI Copilot/i];
  const expectNone = (claims: RegExp[]): void => {
    for (const claim of claims) expect(page()).not.toMatch(claim);
  };

  it('the Free alerts page claims no e-mail, push or SMS delivery', () => {
    render(<AlertsProUpgrade />);

    expectNone([...NOT_SENT, ...NOT_BUILT, /e-?mail/i]);
    expect(page()).toContain('see in the app which ones have triggered');
  });

  it('the upgrade modal claims no priority data', () => {
    render(<ProUpgradeModal isOpen onClose={jest.fn()} />);

    expectNone([...NOT_SENT, ...NOT_BUILT]);
    expect(page()).toContain('without any chart watermark');
  });

  it('the dashboard prompt claims no faster updates', () => {
    render(<UpgradePrompt />);

    expectNone([...NOT_SENT, ...NOT_BUILT, /30s/]);
  });

  it('the landing feature cards claim no push delivery or latency figure', () => {
    render(<LandingFeatures />);

    expectNone(NOT_SENT);
    expect(page()).toContain('marks triggered alerts on your Alerts page');
  });

  it('the help answer on alerts claims no push, e-mail or latency figure', () => {
    render(<HelpPage />);

    expectNone([...NOT_SENT, /e-?mail notifications/i]);
    expect(page()).toContain('How do price alerts work?');
    expect(page()).toContain('marks triggered alerts on your Alerts page');
  });
});

describe('privacy settings', () => {
  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as never;
  });

  it('asks the trader to e-mail for a copy of their data', () => {
    render(<PrivacySettingsPage />);

    expect(
      screen.getByRole('link', { name: /Email us to request your data/ })
    ).toHaveAttribute(
      'href',
      'mailto:privacy@davintrade.app?subject=Data%20Export%20Request'
    );
    expect(
      screen.queryByRole('button', { name: /Request Data Export/ })
    ).not.toBeInTheDocument();
    expect(page()).not.toMatch(/download link/i);
  });
});
