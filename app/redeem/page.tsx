import type { Metadata } from 'next';

import { AccessNotice } from '@/components/legal/access-notice';
import { RedeemView } from '@/components/reseller/redeem-view';
import { getSession } from '@/lib/auth/session';

// A private page: never indexed, never cached. A link or QR code may carry the
// pass code in `?code=`: the page never reads it on the server, so it can never
// appear in the HTML, in a preview card or in a cache; the browser keeps it in
// sessionStorage and removes it from the address bar (see RedeemView).
export const metadata: Metadata = {
  title: 'DavinTrade',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/**
 * `/redeem` (and `/<cc>/redeem`) -- activate a reseller PRO pass code.
 *
 * Pixel-free (`PIXEL_FREE_ROOTS` in lib/consent/paths.ts). The server only
 * decides whether the visitor is signed in; the form posts to
 * `POST /api/reseller/redeem`.
 */
export default async function RedeemPage(): Promise<React.ReactElement> {
  const session = await getSession();
  return (
    <>
      <RedeemView signedIn={Boolean(session?.user?.id)} />
      <AccessNotice />
    </>
  );
}
