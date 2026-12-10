'use client';

/**
 * Presentation mode of the trading workspace (`/terminal-ads`, plan TA-P1).
 *
 * The signed-out ad route shows the PRO workspace over a curated static snapshot
 * (`lib/ads/terminal-ads-snapshot.ts`). The charts, the news banner and the containment strip each
 * fetch their own data, so presentation mode is one injected value they read, not a patched
 * `window.fetch`: `fetchMarket` answers their GET requests from the snapshot and never reaches the
 * network. Without a provider `usePresentation()` is `null` and every consumer behaves exactly as it
 * did before (`/terminal`, `/free`, `/dev/workspace`).
 *
 * @module components/workspace/presentation-context
 */

import { createContext, useContext } from 'react';

export interface PresentationValue {
  /** Answers the market GET requests of the workspace (candles, M5 channel, news, containment). */
  fetchMarket: typeof fetch;
}

const PresentationContext = createContext<PresentationValue | null>(null);

export const PresentationProvider = PresentationContext.Provider;

/** The presentation value, or `null` outside presentation mode. */
export function usePresentation(): PresentationValue | null {
  return useContext(PresentationContext);
}

/**
 * A `fetch` that answers every request with an empty 404 and sends nothing. It stands in for routes
 * the presentation has no data for (and for the chat), so a stray call can never reach a protected
 * route and come back `401`/`403`.
 */
export const fetchNothing: typeof fetch = () =>
  Promise.resolve(new Response(null, { status: 404 }));
