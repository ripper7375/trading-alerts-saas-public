/**
 * Who may see the Free-vs-PRO comparison on `/free` (plan TA-P8).
 *
 * Only a Free account whose browser ran the `/terminal-ads` preview, once per browser. Both facts
 * live in `localStorage` and hold no identifier. Everything here is pure (the caller passes the
 * storage), and an unreadable or unwritable storage never throws.
 */

import {
  PREVIEW_STORAGE_KEY,
  parsePreviewState,
} from '@/lib/ads/preview-clock';

/** `localStorage` key: `'1'` once the comparison has been shown on this browser. */
export const POST_PREVIEW_SEEN_KEY = 'dt_tads_free_modal_seen_v1';

/** Visible time on `/free` before the comparison opens: the workbench comes first. */
export const POST_PREVIEW_MODAL_DELAY_MS = 60_000;

/** Every dictionary key of the comparison; the 20 languages are held to this list by a test. */
export const FREE_MODAL_DICTIONARY_KEYS = [
  'terminalAds.freeModal.title',
  'terminalAds.freeModal.description',
  'terminalAds.freeModal.free_name',
  'terminalAds.freeModal.free_tag',
  'terminalAds.freeModal.free_charts',
  'terminalAds.freeModal.free_time',
  'terminalAds.freeModal.free_watermark',
  'terminalAds.freeModal.free_ai',
  'terminalAds.freeModal.free_alerts',
  'terminalAds.freeModal.pro_name',
  'terminalAds.freeModal.pro_tag',
  'terminalAds.freeModal.pro_price',
  'terminalAds.freeModal.pro_price_four',
  'terminalAds.freeModal.pro_watermark',
  'terminalAds.freeModal.pro_overlay',
  'terminalAds.freeModal.pro_alerts',
  'terminalAds.freeModal.pro_ai',
  'terminalAds.freeModal.pro_trial',
  'terminalAds.freeModal.continue',
  'terminalAds.freeModal.upgrade',
] as const;

export function shouldShowPostPreviewModal(
  isFreeTier: boolean,
  storage: Pick<Storage, 'getItem'> | null | undefined
): boolean {
  if (!isFreeTier || !storage) return false;
  try {
    if (storage.getItem(POST_PREVIEW_SEEN_KEY) === '1') return false;
    return (
      parsePreviewState(storage.getItem(PREVIEW_STORAGE_KEY)).startedAt !== null
    );
  } catch {
    return false;
  }
}

export function markPostPreviewModalSeen(
  storage: Pick<Storage, 'setItem'> | null | undefined
): void {
  try {
    storage?.setItem(POST_PREVIEW_SEEN_KEY, '1');
  } catch {
    // storage is disabled or full: the open page still shows it only once
  }
}
