/**
 * @jest-environment node
 */

import { describe, expect, it } from '@jest/globals';

import { isTerminalAdsLiveAiEnabled } from '@/lib/ads/live-ai-flag';

/**
 * TA-P4: `TERMINAL_ADS_LIVE_AI` can switch the guest chat to live AI only while the analyst itself is
 * `live` for everybody (`replyAvailability`). Every other combination keeps the guided chat.
 */

const LIVE = { REPLY_ENABLED: 'true' } as const;
const BETA = { REPLY_ENABLED: 'true', REPLY_ALLOWED_USER_IDS: 'u1' } as const;
const PLANNED = {} as const;

describe('isTerminalAdsLiveAiEnabled', () => {
  it('is true only when the flag is exactly "true" and the analyst is live', () => {
    expect(
      isTerminalAdsLiveAiEnabled({ ...LIVE, TERMINAL_ADS_LIVE_AI: 'true' })
    ).toBe(true);
  });

  it.each([
    ['planned', PLANNED],
    ['beta', BETA],
  ])(
    'stays false while the analyst is %s, even with the flag on',
    (_name, base) => {
      expect(
        isTerminalAdsLiveAiEnabled({ ...base, TERMINAL_ADS_LIVE_AI: 'true' })
      ).toBe(false);
    }
  );

  it.each([
    ['missing', undefined],
    ['"false"', 'false'],
    ['empty', ''],
    ['"TRUE"', 'TRUE'],
    ['"1"', '1'],
    ['"yes"', 'yes'],
    [' "true" with a space', ' true'],
  ])(
    'stays false when the flag is %s, even with the analyst live',
    (_name, value) => {
      const env =
        value === undefined
          ? { ...LIVE }
          : { ...LIVE, TERMINAL_ADS_LIVE_AI: value };
      expect(isTerminalAdsLiveAiEnabled(env)).toBe(false);
    }
  );

  it('is false by default (nothing set at all)', () => {
    expect(isTerminalAdsLiveAiEnabled({})).toBe(false);
  });

  it('covers every flag x availability combination (planned/beta/live x missing/false/true)', () => {
    const flags = [undefined, 'false', 'true'] as const;
    const bases = { planned: PLANNED, beta: BETA, live: LIVE } as const;
    const enabled: string[] = [];
    for (const [name, base] of Object.entries(bases)) {
      for (const flag of flags) {
        const env =
          flag === undefined
            ? { ...base }
            : { ...base, TERMINAL_ADS_LIVE_AI: flag };
        if (isTerminalAdsLiveAiEnabled(env)) enabled.push(`${name}/${flag}`);
      }
    }
    expect(enabled).toEqual(['live/true']);
  });
});
