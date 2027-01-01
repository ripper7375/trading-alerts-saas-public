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
  isResellerClaimEnabled: jest.fn(),
}));
jest.mock('@/lib/sample-code/config', () => ({
  getSampleCodeSettings: jest.fn(),
}));

jest.mock('@/lib/reseller/example-clips', () => ({
  availableClips: jest.fn(() => []),
}));

import ResellerProgramPage from '@/app/(marketing)/reseller/page';
import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import {
  isResellerClaimEnabled,
  isResellerProgramEnabled,
} from '@/lib/reseller/config';
import { availableClips } from '@/lib/reseller/example-clips';
import { getSampleCodeSettings } from '@/lib/sample-code/config';

const session = getSession as jest.Mock;
const profile = prisma.resellerProfile.findUnique as jest.Mock;
const programEnabled = isResellerProgramEnabled as jest.Mock;
const claimEnabled = isResellerClaimEnabled as jest.Mock;
const sampleSettings = getSampleCodeSettings as jest.Mock;

function samples(effectiveEnabled: boolean): unknown {
  return { effectiveEnabled, settings: { trialDays: { value: 7 } } };
}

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
    claimEnabled.mockResolvedValue(false);
    sampleSettings.mockResolvedValue(samples(false));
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

  describe('the example video link', () => {
    it.each([false, true])(
      'is offered only once a clip is published (program on: %s)',
      async (enabled) => {
        session.mockResolvedValue(null);
        programEnabled.mockResolvedValue(enabled);
        const without: string[] = [];
        collect(await ResellerProgramPage(), without, []);
        expect(without).not.toContain('/reseller/clip');

        (availableClips as jest.Mock).mockReturnValueOnce([{ id: 'x' }]);
        const hrefs: string[] = [];
        const texts: string[] = [];
        collect(await ResellerProgramPage(), hrefs, texts);
        expect(hrefs).toContain('/reseller/clip');
        expect(texts).toContain('reseller.landing.see_clip');
      }
    );
  });

  describe('parts of the program that have their own switch', () => {
    async function texts(): Promise<string[]> {
      session.mockResolvedValue(null);
      const found: string[] = [];
      collect(await ResellerProgramPage(), [], found);
      return found;
    }

    const CLAIM = [
      'reseller.landing.how_intro_claim',
      'reseller.landing.send_title',
      'reseller.landing.send_text',
      'reseller.landing.auto_title',
      'reseller.landing.auto_text',
      'reseller.landing.trust_title',
      'reseller.landing.trust_text',
    ];
    const OPTIONAL = [...CLAIM, 'reseller.landing.samples_title'];

    it('describes none of them while they are off', async () => {
      const found = await texts();

      for (const key of OPTIONAL) expect(found).not.toContain(key);
      expect(found).toContain('reseller.landing.step6_text');
    });

    it('describes claim on redeem in place of the unlock-then-send step', async () => {
      claimEnabled.mockResolvedValue(true);

      const found = await texts();

      expect(found).toEqual(expect.arrayContaining(CLAIM));
      expect(found).not.toContain('reseller.landing.how_intro');
      expect(found).not.toContain('reseller.landing.step6_text');
      // the code goes to the customer before the wholesale payment
      expect(found.indexOf('reseller.landing.send_title')).toBeLessThan(
        found.indexOf('reseller.landing.step5_title')
      );
    });

    // A reseller is told before joining that customers rate them, whatever the switches say.
    it.each([false, true])(
      'has the customer rating step between activation and the View Bonus (claim %s)',
      async (claim) => {
        claimEnabled.mockResolvedValue(claim);
        programEnabled.mockResolvedValue(claim);

        const found = await texts();
        const activation = claim
          ? 'reseller.landing.auto_title'
          : 'reseller.landing.step6_title';
        const rating = found.indexOf('reseller.landing.reviews_title');

        expect(rating).toBeGreaterThan(found.indexOf(activation));
        expect(rating).toBeLessThan(
          found.indexOf('reseller.landing.step7_title')
        );
      }
    );

    it('describes free samples while the sample program is on', async () => {
      sampleSettings.mockResolvedValue(samples(true));

      expect(await texts()).toContain('reseller.landing.samples_title');
    });

    it('says nothing of free samples while the reseller program is off', async () => {
      programEnabled.mockResolvedValue(false);
      sampleSettings.mockResolvedValue(samples(true));

      expect(await texts()).not.toContain('reseller.landing.samples_title');
    });

    it('still renders when the sample settings cannot be read', async () => {
      sampleSettings.mockRejectedValue(new Error('database down'));

      expect(await texts()).not.toContain('reseller.landing.samples_title');
    });
  });
});
