import type { Metadata } from 'next';

import { AccessNotice } from '@/components/legal/access-notice';
import { RedeemView } from '@/components/reseller/redeem-view';
import { ReviewPrompts } from '@/components/reseller/review-prompts';
import { WaitingClaims } from '@/components/reseller/waiting-claim-banner';
import { getSession } from '@/lib/auth/session';
import { isSampleLinkCheckCollecting } from '@/lib/sample-code/config';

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
 * Pixel-free (`PIXEL_FREE_ROOTS` in lib/consent/paths.ts). The server decides
 * whether the visitor is signed in and whether the free sample link check is
 * collecting device traits (off by default); the form posts to
 * `POST /api/reseller/redeem`.
 */
export default async function RedeemPage(): Promise<React.ReactElement> {
  const session = await getSession();
  const signedIn = Boolean(session?.user?.id);
  const collectDeviceTraits = signedIn && (await isSampleLinkCheckCollecting());
  return (
    <>
      <RedeemView
        signedIn={signedIn}
        collectDeviceTraits={collectDeviceTraits}
      />
      {signedIn ? (
        <>
          <WaitingClaims />
          <ReviewPrompts />
        </>
      ) : null}
      <AccessNotice />
    </>
  );
}
