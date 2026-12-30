/**
 * Order T2c: what the free sample review may do by itself with one cluster. Pure: the caller reads
 * the rows and makes the writes. Who may have a sample ended is the Admin button's definition
 * (`lib/sample-code/cluster-actions.ts`); `test/end-refusal-scenarios.ts` holds the two together.
 */

import { reachOf, type AccountLink } from './sample-clusters';

export type EndRefusalCode =
  | 'FIRST_MEMBER'
  | 'CLUSTER_EXEMPT'
  | 'STAFF_ACCOUNT'
  | 'SLIP_IN_REVIEW'
  | 'SAMPLE_NOT_RUNNING';

export interface SampleAccountState {
  role: string;
  tier: string;
  trialStatus: string;
  trialEndDate: Date | null;
  /** When the sample's period ends; null when the account holds no sample grant. */
  sampleEndsAt: Date | null;
  slipInReview: boolean;
}

export function sampleIsRunning(
  state: SampleAccountState | undefined,
  now: Date
): boolean {
  return (
    state !== undefined &&
    state.tier === 'PRO' &&
    state.trialStatus === 'ACTIVE' &&
    state.sampleEndsAt !== null &&
    state.sampleEndsAt > now &&
    state.trialEndDate !== null &&
    state.trialEndDate > now
  );
}

/** Why this account's sample may not be ended, or null when it may. */
export function endRefusal(input: {
  first: boolean;
  exempt: boolean;
  state: SampleAccountState | undefined;
  now: Date;
}): EndRefusalCode | null {
  if (input.first) return 'FIRST_MEMBER';
  if (input.exempt) return 'CLUSTER_EXEMPT';
  if (input.state?.role !== 'USER') return 'STAFF_ACCOUNT';
  if (input.state.slipInReview) return 'SLIP_IN_REVIEW';
  if (!sampleIsRunning(input.state, input.now)) return 'SAMPLE_NOT_RUNNING';
  return null;
}

export interface PlanInput {
  /** Oldest redemption first. */
  memberIds: readonly string[];
  links: readonly AccountLink[];
  exemptReasons: readonly string[];
  states: ReadonlyMap<string, SampleAccountState>;
  /** Accounts an earlier decision covers: left to Admin for good. */
  decided: ReadonlySet<string>;
  minBanClusterSize: number;
  /** What is left of the day's limit. */
  actionsLeft: number;
  now: Date;
}

export interface PlannedAction {
  userId: string;
  end: boolean;
  ban: boolean;
}

export interface ActionPlan {
  /** Why nothing is done for the whole cluster, or null. */
  blocked:
    | 'exempt'
    | 'payment slip in review'
    | 'newest sample not running'
    | null;
  /** Oldest account first. */
  actions: PlannedAction[];
  /** Accounts the rules reach that the day's limit leaves to Admin. */
  overLimit: string[];
}

const nothing = (blocked: ActionPlan['blocked']): ActionPlan => ({
  blocked,
  actions: [],
  overLimit: [],
});

export function planSampleActions(input: PlanInput): ActionPlan {
  const { memberIds, states, now } = input;
  const running = (id: string | undefined): boolean =>
    id !== undefined && sampleIsRunning(states.get(id), now);

  if (input.exemptReasons.length > 0) return nothing('exempt');
  if (memberIds.some((id) => states.get(id)?.slipInReview)) {
    return nothing('payment slip in review');
  }
  // an old cluster is not acted on when the switch is turned on
  if (!running(memberIds[memberIds.length - 1])) {
    return nothing('newest sample not running');
  }

  const reach = reachOf(memberIds, input.links, input.minBanClusterSize);
  const toEnd = new Set(reach.end);
  // nor is an old group banned because a later, weaker link is running
  const toBan = new Set(
    reach.banGroups
      .filter((group) => running(group[group.length - 1]))
      .flatMap((group) => group.slice(1))
  );

  const plan = nothing(null);
  let left = input.actionsLeft;
  for (const userId of memberIds) {
    if (input.decided.has(userId)) continue;
    const state = states.get(userId);
    const end =
      toEnd.has(userId) &&
      endRefusal({
        first: userId === memberIds[0],
        exempt: false,
        state,
        now,
      }) === null;
    const ban = toBan.has(userId) && state?.role === 'USER';
    if (!end && !ban) continue;
    if (left <= 0) {
      plan.overLimit.push(userId);
      continue;
    }
    plan.actions.push({ userId, end, ban });
    left -= 1;
  }
  return plan;
}
