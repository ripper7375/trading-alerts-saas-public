/**
 * The shapes of the User Ban console's answers (order UB-3, section 5.2).
 *
 * No imports from the server: the console's client components use this file too.
 */

/** `review`: open and undecided. `active`: every banned account. `terminated`: closed for good. */
export const BAN_TABS = ['review', 'active', 'terminated'] as const;
export type BanTab = (typeof BAN_TABS)[number];

export const BAN_ACCOUNT_TYPES = [
  'FREE',
  'PRO',
  'AFFILIATE',
  'RESELLER',
] as const;
export type BanAccountType = (typeof BAN_ACCOUNT_TYPES)[number];

export const CASE_REF_PATTERN = /^BC-[0-9A-HJKMNP-TV-Z]{6}$/;

export const BAN_PAGE_SIZE = 25;

export interface BanListQuery {
  tab: BanTab;
  q?: string;
  type?: BanAccountType;
  page: number;
}

export interface BanSummary {
  /** Open cases no admin has opened yet. */
  unseen: number;
  active: number;
  terminated: number;
  /** Appeals arrive with UB-4. */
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
}

export interface BanCaseList {
  cases: BanCaseRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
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
  gate: BanGate;
}
