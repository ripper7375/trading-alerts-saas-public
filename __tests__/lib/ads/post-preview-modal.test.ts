import { describe, expect, it } from '@jest/globals';

import {
  POST_PREVIEW_MODAL_DELAY_MS,
  POST_PREVIEW_SEEN_KEY,
  markPostPreviewModalSeen,
  shouldShowPostPreviewModal,
} from '@/lib/ads/post-preview-modal';
import { PREVIEW_STORAGE_KEY } from '@/lib/ads/preview-clock';

/**
 * TA-P8: who may see the Free-vs-PRO comparison on `/free`. Only a Free account whose browser ran
 * the `/terminal-ads` preview, and only once.
 */

const STARTED = JSON.stringify({
  startedAt: 1_700_000_000_000,
  visibleMs: 12_000,
  endedAt: null,
});

function storageWith(values: Record<string, string>) {
  const data = new Map(Object.entries(values));
  return {
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value);
    },
  };
}

const throwing = {
  getItem: (): string | null => {
    throw new Error('SecurityError');
  },
  setItem: (): void => {
    throw new Error('QuotaExceededError');
  },
};

describe('the constants', () => {
  it('waits 60 seconds and remembers under its own key', () => {
    expect(POST_PREVIEW_MODAL_DELAY_MS).toBe(60_000);
    expect(POST_PREVIEW_SEEN_KEY).toBe('dt_tads_free_modal_seen_v1');
  });
});

describe('shouldShowPostPreviewModal', () => {
  it('is true for a Free account whose browser started the preview', () => {
    const storage = storageWith({ [PREVIEW_STORAGE_KEY]: STARTED });
    expect(shouldShowPostPreviewModal(true, storage)).toBe(true);
  });

  it('is false for a PRO account', () => {
    const storage = storageWith({ [PREVIEW_STORAGE_KEY]: STARTED });
    expect(shouldShowPostPreviewModal(false, storage)).toBe(false);
  });

  it('is false without a preview', () => {
    expect(shouldShowPostPreviewModal(true, storageWith({}))).toBe(false);
  });

  it.each([
    'not json',
    '5',
    '{}',
    '{"startedAt":null,"visibleMs":0,"endedAt":null}',
    '{"startedAt":"yesterday"}',
  ])('is false for the preview state %s', (raw) => {
    const storage = storageWith({ [PREVIEW_STORAGE_KEY]: raw });
    expect(shouldShowPostPreviewModal(true, storage)).toBe(false);
  });

  it('is false once it has been seen', () => {
    const storage = storageWith({ [PREVIEW_STORAGE_KEY]: STARTED });
    markPostPreviewModalSeen(storage);
    expect(storage.getItem(POST_PREVIEW_SEEN_KEY)).toBe('1');
    expect(shouldShowPostPreviewModal(true, storage)).toBe(false);
  });

  it('is false when storage is missing or unreadable', () => {
    expect(shouldShowPostPreviewModal(true, null)).toBe(false);
    expect(shouldShowPostPreviewModal(true, undefined)).toBe(false);
    expect(shouldShowPostPreviewModal(true, throwing)).toBe(false);
  });
});

describe('markPostPreviewModalSeen', () => {
  it('does not throw when storage is missing or unwritable', () => {
    expect(() => markPostPreviewModalSeen(null)).not.toThrow();
    expect(() => markPostPreviewModalSeen(undefined)).not.toThrow();
    expect(() => markPostPreviewModalSeen(throwing)).not.toThrow();
  });
});
