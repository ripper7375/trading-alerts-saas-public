/**
 * A visitor who has chosen nothing follows their device's light/dark setting.
 *
 * @module __tests__/lib/appearance/default-theme.test
 */

import {
  DEFAULT_APPEARANCE_SETTINGS,
  sanitizeAppearanceSettings,
} from '@/lib/appearance/types';

describe('default theme', () => {
  it("follows the device's colour scheme", () => {
    expect(DEFAULT_APPEARANCE_SETTINGS.theme).toBe('system');
  });

  it('is what a missing or malformed theme falls back to', () => {
    expect(sanitizeAppearanceSettings({}).theme).toBe('system');
    expect(sanitizeAppearanceSettings({ theme: 'sepia' }).theme).toBe('system');
  });

  it('keeps an explicit choice', () => {
    expect(sanitizeAppearanceSettings({ theme: 'dark' }).theme).toBe('dark');
    expect(sanitizeAppearanceSettings({ theme: 'light' }).theme).toBe('light');
  });
});
