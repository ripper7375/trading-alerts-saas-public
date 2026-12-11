import { describe, it, expect } from '@jest/globals';

import {
  EMPTY_PREVIEW_STATE,
  PREVIEW_BUDGET_MS,
  PreviewClock,
  isPreviewUsed,
  parsePreviewState,
  remainingSeconds,
  resolvePreviewBudgetMs,
  serializePreviewState,
  splitMinutesSeconds,
  warningThresholdMs,
} from '@/lib/ads/preview-clock';
import {
  formatClock,
  formatCount,
  fillTemplate,
} from '@/lib/ads/preview-format';
import {
  countryPrefixOf,
  isTerminalAdsPath,
  previewLoginHref,
  previewRegisterHref,
} from '@/lib/ads/preview-links';

/**
 * TA-P3: the visible-time clock is pure (it takes `now`), so its rules are tested without a browser:
 * visible time only, persistence round trip, the used-quota state, and the dev-only `previewSeconds`
 * hook that must be dead in production.
 */

function makeClock(
  initial = EMPTY_PREVIEW_STATE,
  budgetMs = PREVIEW_BUDGET_MS
): { clock: PreviewClock; advance: (ms: number) => void } {
  let now = 1_000_000;
  const clock = new PreviewClock({ ...initial }, budgetMs, () => now);
  return {
    clock,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('PreviewClock (visible time)', () => {
  it('has not started, with the whole budget left', () => {
    const { clock } = makeClock();
    expect(clock.hasStarted).toBe(false);
    expect(clock.remainingMs()).toBe(300_000);
    expect(clock.isExpired()).toBe(false);
  });

  it('counts only while visible', () => {
    const { clock, advance } = makeClock();
    clock.start(true);
    advance(60_000);
    expect(clock.elapsedMs()).toBe(60_000);

    clock.setVisible(false); // tab hidden: Facebook app in front, phone locked...
    advance(120_000);
    expect(clock.elapsedMs()).toBe(60_000);
    expect(clock.remainingMs()).toBe(240_000);

    clock.setVisible(true);
    advance(30_000);
    expect(clock.elapsedMs()).toBe(90_000);
  });

  it('does not count a start made while hidden until the tab shows', () => {
    const { clock, advance } = makeClock();
    clock.start(false);
    advance(50_000);
    expect(clock.elapsedMs()).toBe(0);
    clock.setVisible(true);
    advance(10_000);
    expect(clock.elapsedMs()).toBe(10_000);
  });

  it('expires after 300,000 visible ms and stays at 0 remaining', () => {
    const { clock, advance } = makeClock();
    clock.start(true);
    advance(299_999);
    expect(clock.isExpired()).toBe(false);
    advance(1);
    expect(clock.isExpired()).toBe(true);
    advance(5_000);
    expect(clock.remainingMs()).toBe(0);
  });

  it('markEnded stamps endedAt once, stops counting and cannot be restarted', () => {
    const { clock, advance } = makeClock();
    clock.start(true);
    advance(300_000);
    clock.markEnded();
    const first = clock.snapshot();
    expect(first.endedAt).not.toBeNull();
    expect(isPreviewUsed(first)).toBe(true);

    advance(10_000);
    clock.markEnded();
    clock.start(true);
    clock.setVisible(true);
    expect(clock.snapshot()).toEqual(first);
  });

  it('continues a stored preview after a reload (same visible time, no fresh budget)', () => {
    const stored = { startedAt: 5, visibleMs: 200_000, endedAt: null };
    const { clock, advance } = makeClock(stored);
    expect(clock.hasStarted).toBe(true);
    clock.start(true);
    advance(40_000);
    expect(clock.remainingMs()).toBe(60_000);
    expect(clock.snapshot().startedAt).toBe(5);
  });

  it('honours a shortened budget', () => {
    const { clock, advance } = makeClock(EMPTY_PREVIEW_STATE, 8_000);
    clock.start(true);
    advance(8_000);
    expect(clock.isExpired()).toBe(true);
  });
});

describe('preview state storage', () => {
  it('round-trips through the stored string', () => {
    const state = { startedAt: 1700000000000, visibleMs: 12345, endedAt: null };
    expect(parsePreviewState(serializePreviewState(state))).toEqual(state);
  });

  it('treats a missing, corrupt or wrongly typed value as an empty state', () => {
    expect(parsePreviewState(null)).toEqual(EMPTY_PREVIEW_STATE);
    expect(parsePreviewState('')).toEqual(EMPTY_PREVIEW_STATE);
    expect(parsePreviewState('not json')).toEqual(EMPTY_PREVIEW_STATE);
    expect(parsePreviewState('42')).toEqual(EMPTY_PREVIEW_STATE);
    expect(
      parsePreviewState('{"startedAt":"x","visibleMs":-5,"endedAt":false}')
    ).toEqual(EMPTY_PREVIEW_STATE);
  });

  it('reads endedAt as the used-quota marker', () => {
    expect(isPreviewUsed(parsePreviewState('{"endedAt":1700000000000}'))).toBe(
      true
    );
    expect(
      isPreviewUsed(parsePreviewState('{"startedAt":1,"visibleMs":3}'))
    ).toBe(false);
  });
});

describe('?previewSeconds test hook', () => {
  it('shortens the budget outside production', () => {
    expect(resolvePreviewBudgetMs('?previewSeconds=8', 'development')).toBe(
      8_000
    );
    expect(resolvePreviewBudgetMs('?previewSeconds=8', 'test')).toBe(8_000);
    expect(resolvePreviewBudgetMs('?previewSeconds=8', undefined)).toBe(8_000);
  });

  it('is ignored in production, whatever it says', () => {
    expect(resolvePreviewBudgetMs('?previewSeconds=8', 'production')).toBe(
      300_000
    );
    expect(resolvePreviewBudgetMs('?previewSeconds=1', 'production')).toBe(
      300_000
    );
  });

  it('ignores anything that is not 1 to 300 whole seconds and never exceeds the real budget', () => {
    for (const bad of [
      '',
      '?previewSeconds=',
      '?previewSeconds=abc',
      '?previewSeconds=0',
      '?previewSeconds=-4',
      '?previewSeconds=2.5',
      '?x=1',
    ]) {
      expect(resolvePreviewBudgetMs(bad, 'development')).toBe(300_000);
    }
    expect(resolvePreviewBudgetMs('?previewSeconds=9999', 'development')).toBe(
      300_000
    );
  });

  it('is dead code under the real NODE_ENV of the test run when set to production', () => {
    const env = process.env as Record<string, string | undefined>;
    const original = env['NODE_ENV'];
    env['NODE_ENV'] = 'production';
    try {
      expect(resolvePreviewBudgetMs('?previewSeconds=5')).toBe(300_000);
    } finally {
      env['NODE_ENV'] = original;
    }
  });
});

describe('countdown arithmetic', () => {
  it('rounds the displayed seconds up, so 0:00 only appears at the very end', () => {
    expect(remainingSeconds(300_000)).toBe(300);
    expect(remainingSeconds(299_001)).toBe(300);
    expect(remainingSeconds(299_000)).toBe(299);
    expect(remainingSeconds(1)).toBe(1);
    expect(remainingSeconds(0)).toBe(0);
    expect(remainingSeconds(-50)).toBe(0);
    expect(splitMinutesSeconds(272)).toEqual({ minutes: 4, seconds: 32 });
  });

  it('warns at 1:00 for the real budget and at half of a shortened one', () => {
    expect(warningThresholdMs(300_000)).toBe(60_000);
    expect(warningThresholdMs(8_000)).toBe(4_000);
  });
});

describe('formatting and links', () => {
  it('formats M:SS with the language digits', () => {
    expect(formatClock('en-US', 272)).toBe('4:32');
    expect(formatClock('en-US', 7)).toBe('0:07');
    expect(formatClock('en-US', 300)).toBe('5:00');
    // follows Intl: a locale whose default numbering system is Arabic-Indic gets those digits
    // (plain `ar` is Latin in current ICU, so the app's `ar` shows `4:32`)
    expect(formatClock('ar-EG', 272)).toBe('٤:٣٢');
    expect(formatClock('not a locale!', 272)).toBe('4:32');
    expect(formatCount('en-US', 10)).toBe('10');
  });

  it('fills placeholders and leaves unknown ones visible', () => {
    expect(
      fillTemplate('{minutes} min {seconds} s', { minutes: 4, seconds: '32' })
    ).toBe('4 min 32 s');
    expect(fillTemplate('in {seconds} s {other}', { seconds: 3 })).toBe(
      'in 3 s {other}'
    );
  });

  it('keeps the visitor country prefix on the exits', () => {
    expect(countryPrefixOf('/th/terminal-ads')).toBe('/th');
    expect(countryPrefixOf('/terminal-ads')).toBe('');
    expect(countryPrefixOf(null)).toBe('');
    expect(previewLoginHref('/th/terminal-ads')).toBe(
      '/th/login?from=terminal-ads&callbackUrl=%2Fterminal'
    );
    expect(previewLoginHref('/terminal-ads')).toBe(
      '/login?from=terminal-ads&callbackUrl=%2Fterminal'
    );
    expect(previewRegisterHref('/th/terminal-ads')).toBe(
      '/th/register?callbackUrl=%2Fterminal'
    );
  });

  it('recognises the ad paths for the Support Centre button rule', () => {
    expect(isTerminalAdsPath('/terminal-ads')).toBe(true);
    expect(isTerminalAdsPath('/th/terminal-ads')).toBe(true);
    expect(isTerminalAdsPath('/terminal-ads/preview-used')).toBe(true);
    expect(isTerminalAdsPath('/th/terminal-ads/preview-used')).toBe(true);
    expect(isTerminalAdsPath('/terminal')).toBe(false);
    expect(isTerminalAdsPath('/terminal-adsx')).toBe(false);
    expect(isTerminalAdsPath('/')).toBe(false);
    expect(isTerminalAdsPath(null)).toBe(false);
  });
});
