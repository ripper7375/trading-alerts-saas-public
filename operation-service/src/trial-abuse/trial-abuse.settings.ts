/**
 * The `SystemConfig` values the free sample review reads. An Admin writes them in the web app
 * (`lib/sample-code/config.ts`); the keys, defaults and bounds here are a copy of its definitions,
 * and `__tests__/lib/sample-code/trial-abuse-sync.test.ts` compares the two. A missing or
 * unusable value reads as the default, and the default mode is off.
 */

export const SAMPLE_CLUSTER_PATTERN = 'SAMPLE_CODE_CLUSTER';
/** The redeemer's values are purged after this long, so there is nothing older to compare. */
export const SAMPLE_REVIEW_WINDOW_DAYS = 90;

export const TRIAL_ABUSE_SETTINGS = {
  mode: {
    key: 'trial_abuse.mode',
    default: 'off',
    options: ['off', 'shadow', 'enforce'],
  },
  successionDays: {
    key: 'trial_abuse.succession_days',
    default: 14,
    min: 0,
    max: 90,
  },
  maxClusterSize: {
    key: 'trial_abuse.max_cluster_size',
    default: 50,
    min: 2,
    max: 500,
  },
  // the two limits of an automatic action: a setting can make each only more careful
  minBanClusterSize: {
    key: 'trial_abuse.min_ban_cluster_size',
    default: 3,
    min: 3,
    max: 500,
  },
  maxActionsPerDay: {
    key: 'trial_abuse.max_actions_per_day',
    default: 5,
    min: 1,
    max: 5,
  },
} as const;

/** The link check's override list (`lib/sample-code/config.ts`): these ids are never acted on. */
export const EXEMPT_IDS_KEY = 'sample_code_link_check_exempt_user_ids';

export type TrialAbuseMode = (typeof TRIAL_ABUSE_SETTINGS.mode.options)[number];

export function trialAbuseModeOf(raw: string | undefined): TrialAbuseMode {
  const word = raw?.trim().toLowerCase();
  return TRIAL_ABUSE_SETTINGS.mode.options.find((o) => o === word) ?? 'off';
}

export function wholeNumberOf(
  raw: string | undefined,
  setting: { default: number; min: number; max: number }
): number {
  const text = raw?.trim() ?? '';
  const value = Number(text);
  return text !== '' &&
    Number.isInteger(value) &&
    value >= setting.min &&
    value <= setting.max
    ? value
    : setting.default;
}

/** Ids separated by commas or white space, as the web app stores them. */
export function idListOf(raw: string | undefined): string[] {
  return (raw ?? '').split(/[\s,]+/).filter(Boolean);
}
