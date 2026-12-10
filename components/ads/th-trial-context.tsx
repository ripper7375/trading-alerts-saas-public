'use client';

import { createContext, useContext } from 'react';

/**
 * Whether the ad texts should word the trial for a visitor who can start it
 * without a card (WP-B4). The server decides, per request, from the flag and
 * the platform's country header; with no provider the card wording stays, which
 * is true for everyone.
 */
const ThTrialContext = createContext(false);

export function ThTrialProvider({
  available,
  children,
}: {
  available: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ThTrialContext.Provider value={available}>
      {children}
    </ThTrialContext.Provider>
  );
}

export function useThTrial(): boolean {
  return useContext(ThTrialContext);
}
