/**
 * @jest-environment node
 */

/**
 * `/reseller` splits by account: a reseller goes to the portal, everyone else gets the public
 * introduction.
 */
jest.mock('server-only', () => ({}));
jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
jest.mock('@/lib/auth/session', () => ({ getSession: jest.fn() }));
jest.mock('@/lib/db/prisma', () => ({
  prisma: { resellerProfile: { findUnique: jest.fn() } },
}));
jest.mock('@/lib/i18n/server-metadata', () => ({
  localizedMetadata: jest.fn(),
}));
jest.mock('@/lib/i18n/server-translator', () => ({
  getServerLocaleTools: jest.fn(async () => ({
    t: (key: string) => key,
    language: 'en-US',
  })),
}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: jest.fn(),
}));

import ResellerProgramPage from '@/app/(marketing)/reseller/page';
import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { isResellerProgramEnabled } from '@/lib/reseller/config';

const session = getSession as jest.Mock;
const profile = prisma.resellerProfile.findUnique as jest.Mock;
const programEnabled = isResellerProgramEnabled as jest.Mock;

/** Every `href` and text child in the rendered element tree, to see which links the page offers. */
function collect(node: unknown, hrefs: string[], texts: string[]): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (typeof node === 'string') {
    texts.push(node);
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((child) => collect(child, hrefs, texts));
    return;
  }
  const element = node as {
    type?: unknown;
    props?: Record<string, unknown>;
  };
  const props = element.props ?? {};
  if (typeof props['href'] === 'string') hrefs.push(props['href']);
  collect(props['children'], hrefs, texts);
}

describe('/reseller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    programEnabled.mockResolvedValue(true);
  });

  it('shows the introduction to a signed-out visitor without a database read', async () => {
    session.mockResolvedValue(null);

    await expect(ResellerProgramPage()).resolves.toBeTruthy();
    expect(profile).not.toHaveBeenCalled();
  });

  it('shows the introduction to an account that is not a reseller', async () => {
    session.mockResolvedValue({ user: { id: 'user-1' } });
    profile.mockResolvedValue(null);

    await expect(ResellerProgramPage()).resolves.toBeTruthy();
    expect(profile).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true },
    });
  });

  it('sends a reseller to the portal', async () => {
    session.mockResolvedValue({ user: { id: 'user-2' } });
    profile.mockResolvedValue({ id: 'reseller-1' });

    await expect(ResellerProgramPage()).rejects.toThrow(
      'redirect:/reseller/dashboard'
    );
  });

  describe('buttons', () => {
    async function render(): Promise<{ hrefs: string[]; texts: string[] }> {
      session.mockResolvedValue(null);
      const hrefs: string[] = [];
      const texts: string[] = [];
      collect(await ResellerProgramPage(), hrefs, texts);
      return { hrefs, texts };
    }

    it('points Apply at /reseller/apply, the verifier at the directory and Redeem at /redeem', async () => {
      const { hrefs, texts } = await render();

      expect(hrefs).toEqual(
        expect.arrayContaining([
          '/reseller/apply',
          '/reseller/directory',
          '/redeem',
        ])
      );
      expect(texts).toEqual(
        expect.arrayContaining([
          'reseller.landing.apply',
          'reseller.landing.verify',
          'reseller.landing.redeem',
        ])
      );
      expect(texts).not.toContain('reseller.landing.unavailable_title');
    });

    it('shows an invite-only notice instead of dead Apply/Redeem links while the program is off', async () => {
      programEnabled.mockResolvedValue(false);

      const { hrefs, texts } = await render();

      expect(hrefs).not.toContain('/reseller/apply');
      expect(hrefs).not.toContain('/reseller/directory');
      expect(hrefs).not.toContain('/redeem');
      expect(texts).toEqual(
        expect.arrayContaining([
          'reseller.landing.unavailable_title',
          'reseller.landing.unavailable_text',
        ])
      );
    });
  });
});
