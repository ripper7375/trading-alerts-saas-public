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
jest.mock('@/components/reseller/contact-support-button', () => ({
  ContactSupportButton: () => null,
}));

import ResellerProgramPage from '@/app/(marketing)/reseller/page';
import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

const session = getSession as jest.Mock;
const profile = prisma.resellerProfile.findUnique as jest.Mock;

describe('/reseller', () => {
  beforeEach(() => jest.clearAllMocks());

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
});
