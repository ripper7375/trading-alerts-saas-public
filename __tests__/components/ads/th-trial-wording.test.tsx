/**
 * WP-B4: the ad texts say "card required" to everyone except a visitor the
 * server places in Thailand with the no-card trial set up.
 */

import type React from 'react';
import { render, screen } from '@testing-library/react';

import TerminalAdsLayout from '@/app/terminal-ads/layout';
import { PreviewEntryModal } from '@/components/ads/preview-entry-modal';
import { ThTrialProvider } from '@/components/ads/th-trial-context';
import enUS from '@/lib/i18n/dictionaries/en-US.json';

const mockHeaders = jest.fn();
jest.mock('next/headers', () => ({ headers: () => mockHeaders() }));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/appearance/server-appearance', () => ({
  getServerAppearance: async () => ({
    accent: 'blue',
    chartUpColor: '#0f0',
    chartDownColor: '#f00',
    gridOpacity: 50,
  }),
}));
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string) =>
      (
        jest.requireActual('@/lib/i18n/dictionaries/en-US.json') as Record<
          string,
          string
        >
      )[key] ?? key,
  }),
}));

const dictionary = enUS as Record<string, string>;
const CARD = dictionary['terminalAds.entry.small_print']!;
const THAI = dictionary['terminalAds.entry.small_print_th']!;

const modal = <PreviewEntryModal onStart={jest.fn()} />;

describe('ad trial wording', () => {
  it('keeps the card wording with no provider and when the answer is no', () => {
    const view = render(modal);
    expect(screen.getByText(CARD)).toBeInTheDocument();
    view.unmount();

    render(<ThTrialProvider available={false}>{modal}</ThTrialProvider>);
    expect(screen.getByText(CARD)).toBeInTheDocument();
  });

  it('shows the no-card wording when the answer is yes', () => {
    render(<ThTrialProvider available>{modal}</ThTrialProvider>);
    expect(screen.getByText(THAI)).toBeInTheDocument();
    expect(screen.queryByText(CARD)).not.toBeInTheDocument();
  });

  it('says plainly where no card is needed, and what a card trial still does', () => {
    expect(THAI).toMatch(/Thailand/);
    expect(THAI).toMatch(/without a card/);
    expect(THAI).toMatch(/cancel before the trial ends/i);
  });
});

describe('the ad layout decides on the server', () => {
  const ENV = {
    TH_TRANSFER_ENABLED: 'true',
    TRIAL_IDENTITY_HMAC_KEY: 'k'.repeat(32),
    LINE_LOGIN_CHANNEL_ID: 'channel',
    LINE_LOGIN_CHANNEL_SECRET: 'secret',
    NEXT_PUBLIC_APP_URL: 'https://app.example.test',
  };
  const saved = { ...process.env };
  beforeEach(() => Object.assign(process.env, ENV));
  afterAll(() => {
    process.env = saved;
  });

  const wordingFor = async (country: string): Promise<string> => {
    mockHeaders.mockResolvedValue(
      new Headers({ 'x-vercel-ip-country': country })
    );
    const view = render(
      (await TerminalAdsLayout({ children: modal })) as React.ReactElement
    );
    const text = screen.queryByText(THAI) ? 'no-card' : 'card';
    view.unmount();
    return text;
  };

  it('words it for Thailand only', async () => {
    await expect(wordingFor('TH')).resolves.toBe('no-card');
    await expect(wordingFor('MY')).resolves.toBe('card');
  });

  it.each(Object.keys(ENV).filter((key) => key !== 'NEXT_PUBLIC_APP_URL'))(
    'keeps the card wording without %s',
    async (key) => {
      delete process.env[key];
      await expect(wordingFor('TH')).resolves.toBe('card');
    }
  );
});
