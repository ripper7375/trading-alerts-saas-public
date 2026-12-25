'use client';

/**
 * The signed-in buyer's registered codes, on `/redeem` and the plan pages (claim on redeem). Shows
 * nothing when there are none or they cannot be read. When the visit itself activated a claim, the
 * buyer is taken to the plan page, which shows the pass.
 *
 * @module components/reseller/waiting-claim-banner
 */

import { useEffect, useState } from 'react';

import { ClaimNotice } from '@/components/reseller/redeem-notices';
import type { ClaimStatusDto } from '@/lib/reseller/claims';

const goToPlan = (): void => window.location.assign('/settings/billing');

export function WaitingClaims({
  onActivated = goToPlan,
}: {
  onActivated?: () => void;
} = {}): React.ReactElement | null {
  const [claims, setClaims] = useState<ClaimStatusDto[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch('/api/reseller/claims', {
          cache: 'no-store',
        });
        if (!response.ok) return;
        const body = (await response.json()) as {
          claims?: ClaimStatusDto[];
          activated?: number;
        };
        if (alive && (body.activated ?? 0) > 0) onActivated();
        if (alive && Array.isArray(body.claims)) setClaims(body.claims);
      } catch {
        // nothing to show
      }
    })();
    return () => {
      alive = false;
    };
  }, [onActivated]);

  if (claims.length === 0) return null;
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 px-4 py-4">
      {claims.map((claim) => (
        <ClaimNotice key={claim.codeId} claim={claim} />
      ))}
    </div>
  );
}
