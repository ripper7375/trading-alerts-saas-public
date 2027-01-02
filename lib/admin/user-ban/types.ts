/**
 * The shapes of the User Ban console's answers (order UB-3, section 5.2).
 *
 * No imports from the server: the console's client components use this file too.
 */

import type {
  SignupGuardMode,
  TerminateBlockKind,
} from '@trading-alerts/types/user-ban';

/** What Terminate can keep to block new sign-ups (UB-5b), as operation-service answers. */
export interface BanBlockCandidate {
  kind: TerminateBlockKind;
  /** Other active accounts seen with it in the last 90 days. */
  others: number;
  suggested: boolean;
}

/**
 * `review`: open and undecided. `appeals`: an appeal is waiting for an answer. `active`: every
 * banned account. `terminated`: closed for good.
 */
export const BAN_TABS = ['review', 'appeals', 'active', 'terminated'] as const;
export type BanTab = (typeof BAN_TABS)[number];

export const BAN_ACCOUNT_TYPES = [
  'FREE',
  'PRO',
  'AFFILIATE',
  'RESELLER',
] as const;
export type BanAccountType = (typeof BAN_ACCOUNT_TYPES)[number];

export const CASE_REF_PATTERN = /^BC-[0-9A-HJKMNP-TV-Z]{6}$/;
/** The reference a refused person is shown, and quotes to support. */
export const SIGNUP_REF_PATTERN = /^SB-[0-9A-HJKMNP-TV-Z]{6}$/;
/** A block-list entry's id, as far as a route needs to check it. */
export const BLOCK_ENTRY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export const BAN_PAGE_SIZE = 25;

/** The header the step-up token travels in (order UB3-7), here and to operation-service. */
export const USER_BAN_STEP_UP_HEADER = 'X-UserBan-Step-Up';

/** The limits operation-service holds the free text to (`dto/user-ban.dto.ts`). */
export const BAN_TEXT_MIN = 3;
export const BAN_REASON_MAX = 450;
export const BAN_NOTE_MAX = 1_000;

export const BAN_SEARCH_MIN = 2;
export const BAN_SEARCH_LIMIT = 20;

/** `failed`: the database is committed but the live gate was not written. */
export type BanGateResult = 'synced' | 'failed';

/** Where a setting's value in force comes from. `invalid`: the stored row is ignored. */
export type BanSettingSource = 'default' | 'stored' | 'invalid';

export interface BanSetting<T> {
  value: T;
  source: BanSettingSource;
}

/** A user-id entry of the allow-list, with the account it names. */
export interface BanAllowlistEntry {
  userId: string;
  /** `null` when no account has this id. */
  email: string | null;
  reason: string;
  expiresAt: string;
  expired: boolean;
}

export interface BanAdmin {
  id: string;
  email: string;
  name: string | null;
  twoFactorEnabled: boolean;
}

/** `GET settings` (order UB-3, section 5.4). */
export interface BanSettings {
  /** Read only: it governs detection (UB-6). */
  mode: BanSetting<string>;
  requiredApprovals: BanSetting<number>;
  allowedAdminIds: BanSetting<string[]>;
  undoHours: BanSetting<number>;
  /** Hours before a renewal at which admins hear of an undecided case. */
  renewalAlertHours: BanSetting<number>;
  /** `cancel_after_undo_window`, or anything else to leave billing to a person. */
  billingOnTerminate: BanSetting<string>;
  /** Whether the sign-up and sign-in pages record the browser used (UB-5a). */
  identityCapture: BanSetting<boolean>;
  /** What a sign-up that matches the block list meets (UB-5b). */
  signupGuard: BanSetting<SignupGuardMode>;
  /** The decoy API paths (design §8.8). */
  decoyPaths: BanSetting<string[]>;
  allowlist: {
    entries: BanAllowlistEntry[];
    /** Device and network entries: kept as they are. */
    otherEntries: number;
    source: BanSettingSource;
  };
  /** The active administrators. */
  admins: BanAdmin[];
  currentAdminId: string;
  /** The newest change of an editable row, named by a save; `null` while there is none. */
  version: string | null;
}

/** `unknown`: Redis did not answer. */
export type KillSwitchState = 'on' | 'off' | 'unknown';

/** What an action of operation-service answers. */
export interface BanActionAnswer {
  /** After terminate, undo or unban: what Stripe still has to do (order UB-3e). */
  billing?: 'pending' | 'scheduled' | 'synced' | 'by_hand';
  outcome?: string;
  caseRef?: string | null;
  gate?: BanGateResult;
}

/** Why an account cannot be banned by hand; `null` when it can. */
export type BanBlock = 'ADMIN' | 'BANNED' | 'TERMINATED' | null;

/** A result of the manual-ban search. */
export interface BanCandidate {
  id: string;
  email: string;
  name: string | null;
  tier: string;
  blocked: BanBlock;
}

export interface BanListQuery {
  tab: BanTab;
  q?: string;
  type?: BanAccountType;
  page: number;
}

/** What the two lists of the sign-up guard are asked for. */
export interface BanSearchQuery {
  q?: string;
  page: number;
}

/** A sign-up the guard refused or sent to review (order UB-5c). No hash, no identifier. */
export interface BanSignupRow {
  /** SB-XXXXXX */
  ref: string;
  createdAt: string;
  decision: string;
  score: number;
  provider: string;
  /** References of the matched cases, strongest first. */
  cases: string[];
  /** `OPEN`, `ALLOWED` or `DISMISSED`. */
  status: string;
  /** An open refusal: an admin can let the person sign up. */
  canAllow: boolean;
}

export interface BanSignupList {
  signups: BanSignupRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** One entry of the block list: what kind it is, never its value. */
export interface BanBlockEntry {
  id: string;
  kind: string;
  createdAt: string;
  /** Null while it has no end. */
  expiresAt: string | null;
  /** Seen on two or more other accounts: it counts half. */
  shared: boolean;
}

export interface BanBlockedCase {
  /** Null when the case is gone. */
  caseRef: string | null;
  entries: BanBlockEntry[];
}

export interface BanBlockList {
  cases: BanBlockedCase[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** Another account seen on a browser this account used (order UB-5c). Read only. */
export interface BanLinkedAccount {
  maskedEmail: string;
  tier: string;
  accountStatus: string;
  lastSeenAt: string;
  /** How many of this account's browsers it was seen on. */
  sharedBrowsers: number;
  /** Its newest ban case, if it has one. */
  caseRef: string | null;
}

export interface BanSummary {
  /** Open cases no admin has opened yet; an appealed case is counted by its appeal instead. */
  unseen: number;
  active: number;
  terminated: number;
  /** Appeals nobody has answered yet. */
  appealsPending: number;
}

export interface BanCaseRow {
  ref: string;
  status: string;
  maskedEmail: string;
  types: BanAccountType[];
  bannedAt: string;
  summary: string;
  score: number;
  seen: boolean;
  terminationRequested: boolean;
  undoUntil: string | null;
  /** When the waiting appeal was sent. Appeals tab only. */
  appealSubmittedAt?: string;
}

export interface BanCaseList {
  cases: BanCaseRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Hours within which an appeal should be answered. Appeals tab only. */
  appealTargetHours?: number;
}

/** Who did something: the system, or an account that may since be gone. */
export interface BanActor {
  id: string;
  name: string | null;
  email: string | null;
}

/**
 * Does Redis say what the database says about the account? `unknown`: Redis gave no answer.
 */
export type BanGateState = 'match' | 'mismatch' | 'unknown';

export interface BanGate {
  state: BanGateState;
  /** What the database says: should the account be refused? */
  shouldBeClosed: boolean;
}

/** What the suspended person wrote (order UB-4). Hostile by construction. */
export interface BanAppeal {
  /** `PENDING`: nobody has answered it. `REVIEWED`: answered. */
  status: string;
  message: string;
  /** The one note that may follow within a day. */
  addendum: string | null;
  /** The language the person used, such as `th` or `pt-BR`. */
  locale: string | null;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy: BanActor | null;
}

export interface BanCaseDetail {
  case: {
    ref: string;
    status: string;
    trigger: string;
    mode: string;
    ruleIds: string[];
    score: number;
    summary: string;
    accountTakeoverHint: boolean;
    bannedAt: string;
    bannedBy: BanActor | null;
    seenAt: string | null;
    resolution: string | null;
    resolvedAt: string | null;
    resolvedBy: BanActor | null;
    resolutionNote: string | null;
    undoUntil: string | null;
    probationUntil: string | null;
    terminationRequestedBy: BanActor | null;
    terminationRequestedAt: string | null;
    version: number;
  };
  user: {
    id: string;
    name: string | null;
    email: string;
    tier: string;
    role: string;
    accountStatus: string;
    isActive: boolean;
    createdAt: string;
  } | null;
  /** What the ban system holds for billing; null while it never touched it (order UB-3e). */
  billing: {
    /** The case wants collection paused. */
    paused: boolean;
    status: 'pending' | 'scheduled' | 'synced' | 'by_hand';
    note: string | null;
    /** The last attempt failed; the worker retries. */
    failing: boolean;
  } | null;
  /** What a terminate can do about the subscription: by itself, only by hand, or nothing. */
  terminateBilling: 'automatic' | 'by_hand' | 'none';
  subscription: {
    status: string;
    planType: string | null;
    provider: string | null;
    /** The next renewal of a card plan, or the end of a prepaid one. */
    renewsAt: string | null;
    cancelAtPeriodEnd: boolean;
    stripeSubscriptionId: string | null;
  } | null;
  affiliate: {
    profileId: string;
    status: string;
    /** Sums in USD of the commissions not yet paid. */
    pendingUsd: number;
    approvedUnpaidUsd: number;
  } | null;
  reseller: {
    profileId: string;
    status: string;
    partnerHandle: string;
  } | null;
  deletionRequest: {
    status: string;
    requestedAt: string;
    confirmedAt: string | null;
    expiresAt: string;
  } | null;
  /** The case's one appeal, if the person sent one. */
  appeal: BanAppeal | null;
  /** Detection signals. Empty until the detection engine exists (UB-6). */
  evidence: {
    id: string;
    createdAt: string;
    ruleId: string;
    severity: string;
    points: number;
    method: string | null;
    route: string | null;
    status: number | null;
  }[];
  audit: {
    id: string;
    createdAt: string;
    actorType: string;
    actor: BanActor | null;
    action: string;
    /** `key: value` lines of the row's detail, cleaned. */
    detail: string[];
  }[];
  /** Other accounts seen on the same browsers. */
  linkedAccounts: BanLinkedAccount[];
  gate: BanGate;
}

/**
 * An account on the Watchlist (order UB-6a): its stored signals reached "watch" or "would ban".
 * Nothing was done to the account.
 */
/** One hostile input of an account: where it was and a short extract. Plain, hostile text. */
export interface BanWatchMatch {
  ruleId: string;
  field: string;
  matchClass: string;
  extract: string;
  at: string;
}

export interface BanWatchRow {
  userId: string;
  maskedEmail: string;
  /** The strongest verdict any of its signals recorded; `flagged`: matched input only. */
  verdict: 'flagged' | 'watch' | 'would_ban';
  /** The highest score recorded with one of those signals. */
  score: number;
  signals: number;
  rules: string[];
  /** The most frequent routes, by template. */
  routes: string[];
  /** The newest different matched inputs. */
  matches: BanWatchMatch[];
  /** For a rule that counts tries, the most it counted (rule id to number). */
  attempts?: Record<string, number>;
  firstAt: string;
  lastAt: string;
}

/** An administrator's answer to a Watchlist row (order UB-7d1). */
export const BAN_REVIEW_VERDICTS = ['real', 'false_positive'] as const;
export type BanReviewVerdict = (typeof BAN_REVIEW_VERDICTS)[number];

/** One rule in one month, from the records still kept. */
export interface BanRuleMonth {
  /** `2027-01`, in UTC. */
  month: string;
  ruleId: string;
  signals: number;
  accounts: number;
  /** Signals that reached "watch", and "would ban". */
  watch: number;
  wouldBan: number;
  /** Reviews of signals whose newest was of this month. */
  real: number;
  falsePositive: number;
}

export interface BanReviewEntry {
  id: string;
  at: string;
  admin: string;
  userId: string;
  maskedEmail: string;
  rules: string[];
  verdict: BanReviewVerdict;
  note: string;
}

export interface BanStatistics {
  rules: BanRuleMonth[];
  /** The review log, newest first, one page of it. */
  reviews: BanReviewEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface BanWatchList {
  accounts: BanWatchRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
