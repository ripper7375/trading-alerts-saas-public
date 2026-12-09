/**
 * Renders its children only while the affiliate program may be advertised.
 *
 * With the SystemConfig discount and commission both at 0 the program is
 * neutral and hidden from public pages; it still works by direct link. While
 * the config is loading nothing is rendered, so nothing flashes onto the page.
 * Server-rendered pages use this wrapper for an affiliate link or button.
 *
 * @module components/affiliate/affiliate-program-gate
 */

'use client';

import type { ReactNode } from 'react';

import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';

export interface AffiliateProgramGateProps {
  children: ReactNode;
}

export function AffiliateProgramGate({
  children,
}: AffiliateProgramGateProps): React.ReactElement | null {
  const { programVisible } = useAffiliateConfig();
  return programVisible ? <>{children}</> : null;
}
