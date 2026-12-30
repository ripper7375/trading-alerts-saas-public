/**
 * What may end a free sample. The Admin's button (web, `lib/sample-code/cluster-actions.ts`) and
 * the review job (`src/trial-abuse/sample-actions.ts`) each keep their own copy of the rules, and
 * both test suites run every row of this table. A new refusal gets a row here first.
 */

import type { EndRefusalCode } from '../src/trial-abuse/sample-actions';

export interface EndScenario {
  name: string;
  /** The account is the first redeemer of its cluster. */
  first?: boolean;
  /** Another account of the cluster pays. */
  exempt?: boolean;
  /** A bank transfer slip of this account is waiting for review. */
  slip?: boolean;
  role?: string;
  tier?: string;
  trialStatus?: string;
  /** Days from now; `null` means the account has no trial end date. */
  trialEndsInDays?: number | null;
  /** `null` means the account has no trial grant. */
  grant?: { path?: string; endsInDays?: number } | null;
  /** `null` means the sample may be ended. */
  refusal: EndRefusalCode | null;
}

export const END_SCENARIOS: readonly EndScenario[] = [
  { name: 'a running sample', refusal: null },
  { name: 'the first redeemer', first: true, refusal: 'FIRST_MEMBER' },
  {
    name: 'the first redeemer of an exempt cluster',
    first: true,
    exempt: true,
    refusal: 'FIRST_MEMBER',
  },
  { name: 'an exempt cluster', exempt: true, refusal: 'CLUSTER_EXEMPT' },
  { name: 'a staff account', role: 'SUPPORT', refusal: 'STAFF_ACCOUNT' },
  { name: 'a slip in review', slip: true, refusal: 'SLIP_IN_REVIEW' },
  {
    name: 'a slip in review and a finished sample',
    slip: true,
    grant: { endsInDays: -1 },
    refusal: 'SLIP_IN_REVIEW',
  },
  { name: 'the Free plan', tier: 'FREE', refusal: 'SAMPLE_NOT_RUNNING' },
  {
    name: 'an expired trial',
    trialStatus: 'EXPIRED',
    refusal: 'SAMPLE_NOT_RUNNING',
  },
  {
    name: 'a converted trial',
    trialStatus: 'CONVERTED',
    refusal: 'SAMPLE_NOT_RUNNING',
  },
  {
    name: 'no trial end date',
    trialEndsInDays: null,
    refusal: 'SAMPLE_NOT_RUNNING',
  },
  {
    name: 'a trial end date in the past',
    trialEndsInDays: -1,
    refusal: 'SAMPLE_NOT_RUNNING',
  },
  { name: 'no grant', grant: null, refusal: 'SAMPLE_NOT_RUNNING' },
  {
    name: 'a grant from another kind of trial',
    grant: { path: 'card' },
    refusal: 'SAMPLE_NOT_RUNNING',
  },
  {
    name: 'a finished sample',
    grant: { endsInDays: -1 },
    refusal: 'SAMPLE_NOT_RUNNING',
  },
  {
    name: 'a sample ending this instant',
    grant: { endsInDays: 0 },
    refusal: 'SAMPLE_NOT_RUNNING',
  },
];
