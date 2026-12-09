import { useSyncExternalStore } from 'react';

const subscribeNever = (): (() => void) => () => {};

/**
 * True while React renders on the server and while it hydrates that markup,
 * false for every render that starts in the browser (`useSyncExternalStore`
 * uses `getServerSnapshot` for exactly those two cases).
 *
 * A <Suspense> boundary can hydrate long after the rest of the page, when
 * context has already moved on; this is still true for that late hydration.
 */
export function useIsServerOrHydrating(): boolean {
  return !useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  );
}
