'use client';

import { useSyncExternalStore } from 'react';

/** Tailwind's `md` breakpoint is 768 px; "below md" is everything narrower. */
export const BELOW_MD_QUERY = '(max-width: 767.98px)';

function subscribe(onChange: () => void): () => void {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return () => undefined;
  }
  const mql = window.matchMedia(BELOW_MD_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

function getSnapshot(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(BELOW_MD_QUERY).matches
  );
}

/**
 * Whether the viewport is narrower than 768 px (`< md`). `null` while the server renders and while
 * the client hydrates: the width is not known there, and the caller shows a neutral placeholder
 * instead of guessing (a guess would hydrate the wrong layout and mount the heavy panels twice).
 * Without `matchMedia` (jsdom) the answer is `false`, the desktop layout.
 */
export function useBelowMd(): boolean | null {
  return useSyncExternalStore<boolean | null>(
    subscribe,
    getSnapshot,
    () => null
  );
}
