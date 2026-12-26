import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import PrivacyPage from '@/app/(marketing)/privacy/page';
import PrivacySettingsPage from '@/app/settings/privacy/page';
import { PreviewLifecycle } from '@/components/ads/preview-lifecycle';
import { PreviewQuotaView } from '@/components/ads/preview-quota-view';
import { ConsentBanner } from '@/components/consent/consent-banner';
import { ConsentProvider } from '@/components/consent/consent-provider';
import { CookieSettingsModal } from '@/components/consent/cookie-settings-modal';
import { redactAnalyticsEvent } from '@/components/consent/site-analytics';
import { MarketingFooter } from '@/components/marketing/marketing-footer';
import { PREVIEW_STORAGE_KEY } from '@/lib/ads/preview-clock';
import type { ConsentRecord } from '@/lib/consent/consent';

/**
 * TA-T2: the banner (who sees it and when), the settings dialog, the three places consent can be
 * withdrawn from, the counsel text of /privacy and what Web Analytics is allowed to send.
 */

let mockPathname = '/';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ replace: jest.fn() }),
}));

const mockT = (() => {
  const dictionary = require('@/lib/i18n/dictionaries/en-US.json') as Record<
    string,
    string
  >;
  return (key: string, fallback?: string) => dictionary[key] ?? fallback ?? key;
})();

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    language: 'en-US',
    t: (key: string, fallback?: string) => mockT(key, fallback),
  }),
}));

jest.mock('@/lib/i18n/server-translator', () => ({
  getServerTranslator: async () => (key: string, fallback?: string) =>
    mockT(key, fallback),
}));

// jsdom has no modal <dialog>
const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;

const fetchMock = jest.fn();

beforeEach(() => {
  mockPathname = '/';
  window.localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  global.fetch = fetchMock as never;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  proto.showModal = originalShowModal;
  proto.close = originalClose;
});

function withConsent(
  children: React.ReactNode,
  initialConsent: ConsentRecord | null = null
) {
  return render(
    <ConsentProvider initialConsent={initialConsent}>
      <ConsentBanner />
      {children}
      <CookieSettingsModal />
    </ConsentProvider>
  );
}

const banner = () => screen.queryByTestId('consent-banner');
const modal = () => screen.getByTestId('cookie-settings-modal');

async function press(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

function sentChoices(): string[] {
  return fetchMock.mock.calls
    .filter(([url]) => url === '/api/tracking/consent')
    .map(([, init]) => (init as RequestInit).body as string);
}

describe('ConsentBanner', () => {
  it('asks a visitor with no answer, with two equally prominent buttons and the policy link', () => {
    withConsent(null);

    const region = screen.getByRole('region', { name: 'Your privacy choices' });
    const accept = within(region).getByRole('button', {
      name: 'Accept',
    });
    const reject = within(region).getByRole('button', {
      name: 'Reject',
    });
    expect(accept.className).toBe(reject.className);
    expect(region).toHaveTextContent(
      'across davintrade.app and davintrade.com'
    );
    expect(
      within(region).getByRole('link', { name: 'Privacy Policy' })
    ).toHaveAttribute('href', '/privacy');
    // nothing is sent until a button is pressed
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['accept', 'reject'] as const)(
    'stays away after a recorded %s of the current version',
    (choice) => {
      withConsent(null, { version: 'v1', choice });
      expect(banner()).toBeNull();
    }
  );

  it('asks again when the record belongs to an older version', () => {
    withConsent(null, { version: 'v0', choice: 'accept' });
    expect(banner()).not.toBeNull();
  });

  it.each(['/admin', '/admin/users', '/th/admin'])(
    'is never shown on %s',
    (pathname) => {
      mockPathname = pathname;
      withConsent(null);
      expect(banner()).toBeNull();
    }
  );

  it.each([
    ['Accept', 'accept'],
    ['Reject', 'reject'],
  ])('%s saves the choice and closes the banner', async (name, choice) => {
    withConsent(null);

    await press(screen.getByRole('button', { name }));

    // an Accept also says where it was made (TA-T3); a Reject says nothing more
    expect(sentChoices().map((body) => JSON.parse(body))).toEqual([
      choice === 'accept'
        ? {
            choice,
            version: 'v1',
            context: expect.objectContaining({ path: '/' }),
          }
        : { choice, version: 'v1' },
    ]);
    expect(banner()).toBeNull();
  });

  it('stays, and says so, when the choice cannot be saved', async () => {
    fetchMock.mockResolvedValue({ ok: false });
    withConsent(null);

    await press(screen.getByRole('button', { name: 'Accept' }));

    expect(banner()).not.toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'We could not save your choice'
    );
  });
});

describe('ConsentBanner on /terminal-ads', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function renderPreview() {
    return withConsent(
      <PreviewLifecycle>
        <div>workspace</div>
      </PreviewLifecycle>
    );
  }

  it.each(['/terminal-ads', '/th/terminal-ads'])(
    'waits for the entry modal to close, then shows while the clock runs (%s)',
    (pathname) => {
      mockPathname = pathname;
      renderPreview();

      expect(screen.getByTestId('preview-entry-modal')).toBeInTheDocument();
      expect(banner()).toBeNull();

      fireEvent.click(
        within(screen.getByTestId('preview-entry-modal')).getByRole('button', {
          name: mockT('terminalAds.entry.start'),
        })
      );

      expect(banner()).not.toBeNull();
    }
  );

  it('leaves again when the end modal opens', () => {
    mockPathname = '/terminal-ads';
    renderPreview();
    fireEvent.click(
      screen.getByRole('button', { name: mockT('terminalAds.entry.start') })
    );
    expect(banner()).not.toBeNull();

    act(() => {
      jest.advanceTimersByTime(301_000);
    });

    expect(banner()).toBeNull();
  });

  it('shows on the quota screen reached from localStorage', () => {
    mockPathname = '/terminal-ads';
    window.localStorage.setItem(
      PREVIEW_STORAGE_KEY,
      JSON.stringify({
        startedAt: Date.now(),
        visibleMs: 300_000,
        endedAt: Date.now(),
      })
    );
    renderPreview();

    expect(screen.getByTestId('preview-quota')).toBeInTheDocument();
    expect(banner()).not.toBeNull();
  });

  it('shows on the quota page the middleware rewrites to', () => {
    mockPathname = '/terminal-ads';
    withConsent(<PreviewQuotaView />);
    expect(banner()).not.toBeNull();
  });

  it('is hidden on the route before the preview says anything', () => {
    mockPathname = '/terminal-ads';
    withConsent(null);
    expect(banner()).toBeNull();
  });
});

describe('Cookie settings dialog', () => {
  const trigger = () => screen.getByTestId('cookie-settings-trigger');

  it('opens from the footer, which names the sole proprietorship', async () => {
    withConsent(<MarketingFooter />, { version: 'v1', choice: 'reject' });

    expect(
      screen.getAllByText(/ดาวินเทรดแอป \(DavinTrade App\)/).length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/LLC/)).not.toBeInTheDocument();
    expect(screen.queryByText(/DavinTrade AI, Inc/)).not.toBeInTheDocument();
    expect(modal()).not.toHaveAttribute('open');

    expect(trigger()).toHaveTextContent('Cookie settings');
    await press(trigger());

    expect(modal()).toHaveAttribute('open');
    expect(modal()).toHaveTextContent('Always active');
    expect(modal()).toHaveTextContent(
      'hashed data already sent to Meta before withdrawal cannot be recalled'
    );
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('withdraws: the switch starts on, and saving it off sends a reject', async () => {
    withConsent(<MarketingFooter />, { version: 'v1', choice: 'accept' });
    await press(trigger());
    const toggle = screen.getByRole('switch', {
      name: 'Marketing & ad attribution',
    });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await press(toggle);
    await press(screen.getByRole('button', { name: 'Save preferences' }));

    expect(sentChoices()).toEqual([
      JSON.stringify({ choice: 'reject', version: 'v1' }),
    ]);
    expect(modal()).not.toHaveAttribute('open');

    // and the next opening shows the new choice
    await press(trigger());
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });

  it('closes without saving', async () => {
    withConsent(<MarketingFooter />, { version: 'v1', choice: 'accept' });
    await press(trigger());

    await press(screen.getByRole('button', { name: 'Close' }));

    expect(modal()).not.toHaveAttribute('open');
    expect(sentChoices()).toEqual([]);
  });

  it('opens from Settings -> Privacy, which keeps the data export request', async () => {
    fetchMock.mockResolvedValue({ ok: false });
    withConsent(<PrivacySettingsPage />, { version: 'v1', choice: 'reject' });

    await press(screen.getByRole('button', { name: 'Manage cookie settings' }));

    expect(modal()).toHaveAttribute('open');
    expect(
      screen.getByRole('link', { name: /Email us to request your data/ })
    ).toHaveAttribute(
      'href',
      'mailto:privacy@davintrade.app?subject=Data%20Export%20Request'
    );
  });
});

const mockReviewsOn = jest.fn(async () => false);
jest.mock('@/lib/reseller/config', () => ({
  isResellerReviewsEnabled: () => mockReviewsOn(),
}));

describe('/privacy', () => {
  it('says reviews are public only while reviews are on', async () => {
    const off = withConsent(await PrivacyPage(), {
      version: 'v1',
      choice: 'reject',
    });
    expect(off.container.textContent).not.toContain('Public reviews');
    off.unmount();

    mockReviewsOn.mockResolvedValueOnce(true);
    const on = withConsent(await PrivacyPage(), {
      version: 'v1',
      choice: 'reject',
    });
    expect(on.container.textContent).toContain('Public reviews');
    expect(on.container.textContent).toContain(
      'deleting your account removes it. If you enter a reseller’s code that cannot be used, we record that so you can rate the reseller.'
    );
  });

  it('carries the counsel-approved text of 2026-12-07, with the TA-P9 preview-storage lines (Davin 2026-12-08, counsel pending)', async () => {
    const { container } = withConsent(await PrivacyPage(), {
      version: 'v1',
      choice: 'reject',
    });
    const text = container.textContent ?? '';

    for (const sentence of [
      'Effective Date: December 7, 2026',
      'processed securely via Stripe (or our authorized payment processors)',
      'we do not use private trading credentials or guest preview inputs to train external models',
      'Advertising measurement partners (Meta Platforms — opt-in only)',
      'Vercel Web Analytics in cookieless mode',
      'Cookies, Local Storage & Consent Choices',
      'dt_tads_used cookie, 365 days',
      'dt_tads_preview_v1 in localStorage',
      // TA-P9 (Davin sign-off 2026-12-08): the TA-P8 key, and where the preview record is read
      'dt_tads_free_modal_seen_v1 in localStorage',
      'If you later open the Free workspace in the same browser, the preview record is read there',
      'Consent choice record (dt_consent cookie)',
      'First-party visitor token (dt_vt, HttpOnly cookie)',
      'previously sent events cannot be recalled retroactively',
      'Shared first-party attribution database (davintrade.app & davintrade.com)',
      'purged after 13 months',
      'externalIdHash',
      'ดาวินเทรดแอป (DavinTrade App)',
      'Proprietor: Mr. Dhapanart Kevalee',
      'privacy@davintrade.app',
    ]) {
      expect(text).toContain(sentence);
    }
    expect(text).not.toMatch(/dLocal/i);
    expect(text).not.toContain('August 16, 2026');
    expect(text).not.toContain('We do not use third-party advertising');
    expect(text).not.toContain('Used solely on /terminal-ads');
    // drafting notes of the counsel brief are not page text
    expect(text).not.toContain('if enabled by counsel');
    expect(text).not.toContain('MARKETING_DB');
  });

  it('opens the cookie settings from section 5', async () => {
    withConsent(await PrivacyPage(), { version: 'v1', choice: 'reject' });

    await press(screen.getByTestId('cookie-settings-trigger'));

    expect(modal()).toHaveAttribute('open');
  });
});

describe('Web Analytics redaction', () => {
  const send = (url: string) =>
    redactAnalyticsEvent({ type: 'pageview', url })?.url ?? null;

  it('keeps campaign tags and drops every other parameter and the fragment', () => {
    expect(
      send(
        'https://davintrade.app/reset-password?token=secret&utm_source=fb&fbclid=abc&email=a%40b.co#x'
      )
    ).toBe('https://davintrade.app/reset-password?utm_source=fb');
    expect(send('https://davintrade.app/pricing')).toBe(
      'https://davintrade.app/pricing'
    );
  });

  it('sends nothing from the admin panel', () => {
    expect(send('https://davintrade.app/admin/users')).toBeNull();
    expect(send('https://davintrade.app/th/admin')).toBeNull();
  });
});
