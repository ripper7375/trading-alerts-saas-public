'use client';

/**
 * How `/terminal-ads` tells the consent banner when it may appear (order TA-T2): not while the page is
 * loading, nor over the entry or end modal. The preview surfaces that leave room for it (the running
 * preview, the quota screen) hold the gate open while they are mounted. Closed by default, so nothing
 * flashes before the preview has decided its phase. A small store, so neither side imports the other.
 */
import { useEffect, useSyncExternalStore } from 'react';

let holders = 0;
const listeners = new Set<() => void>();

function change(delta: number): void {
  holders += delta;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For a preview surface: while `allowed`, the banner may show. */
export function useAllowConsentBannerOnPreview(allowed: boolean): void {
  useEffect(() => {
    if (!allowed) return;
    change(1);
    return () => change(-1);
  }, [allowed]);
}

/** For the banner. */
export function useIsConsentBannerAllowedOnPreview(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => holders > 0,
    () => false
  );
}
