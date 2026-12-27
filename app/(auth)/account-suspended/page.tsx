import type { Metadata } from 'next';

import { AccountSuspendedCard } from '@/components/auth/account-suspended-card';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * `/account-suspended` (lib/auth/account-suspended.ts). Public, because a suspended account has no
 * session, and the same for every visitor. Pixel-free (`PIXEL_FREE_ROOTS` in lib/consent/paths.ts).
 */
export default function AccountSuspendedPage(): React.JSX.Element {
  return <AccountSuspendedCard />;
}
