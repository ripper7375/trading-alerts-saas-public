/**
 * Reseller application validation (Milestone 6c): the 0-100 score, the hard gates, the Thai
 * national ID checksum and the PDF editor flag.
 *
 * Pure: no database, no I/O, no network and no OCR / AI service (an identity document never leaves
 * our own storage), safe to import in the browser. The server recomputes every figure from stored
 * facts and the admin checklist; a score sent by a client is never read.
 *
 * Rubric: reseller-program-operational-workflow.md, "Validation Score System".
 *
 * @module lib/reseller/application-scoring
 */

import { z } from 'zod';

export const SCORING_VERSION = 'v1';

export const CHECK_RESULTS = ['PASS', 'PARTIAL', 'FAIL', 'PENDING'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];

export const VALIDATION_TIERS = [
  'BLOCKED',
  'STRONG',
  'REVIEW',
  'HOLD',
] as const;
export type ValidationTier = (typeof VALIDATION_TIERS)[number];

/**
 * Every line of the rubric: its points, what a PARTIAL earns (the four cross-document pairs only)
 * and whether the system decides it (`auto`) or an admin does.
 */
export const CHECK_ITEMS = {
  // 1. Account and reachability (20)
  emailVerified: { points: 5, partial: null, auto: true },
  phoneVerified: { points: 8, partial: null, auto: true },
  messagingReply: { points: 4, partial: null, auto: false },
  countryConsistency: { points: 3, partial: null, auto: false },
  // 2. Cross-document match (40)
  matchIdentity: { points: 10, partial: 7, auto: false }, // A <-> B
  matchBankHolder: { points: 8, partial: 5, auto: false }, // A <-> C
  matchIdBank: { points: 8, partial: 5, auto: false }, // B <-> C (anti-mule)
  matchAddressBill: { points: 10, partial: 5, auto: false }, // D <-> A/B
  videoKyc: { points: 4, partial: null, auto: false },
  // 3. Financial and anti-fraud (20)
  bankDocReadable: { points: 6, partial: null, auto: false },
  walletFormat: { points: 4, partial: null, auto: true },
  noDuplicates: { points: 10, partial: null, auto: true },
  // 4. Document integrity (10)
  fileIntegrity: { points: 5, partial: null, auto: false },
  scanQuality: { points: 5, partial: null, auto: false },
  // 5. Creator quality (10)
  channelOwnership: { points: 5, partial: null, auto: false },
  channelRelevance: { points: 5, partial: null, auto: false },
} as const satisfies Record<
  string,
  { points: number; partial: number | null; auto: boolean }
>;

export type CheckItemId = keyof typeof CHECK_ITEMS;
export const CHECK_ITEM_IDS = Object.keys(CHECK_ITEMS) as CheckItemId[];
export const ADMIN_CHECK_ITEM_IDS = CHECK_ITEM_IDS.filter(
  (id) => !CHECK_ITEMS[id].auto
);

export const checklistEntrySchema = z.object({
  result: z.enum(CHECK_RESULTS),
  note: z.string().trim().max(500).optional(),
  source: z.enum(['AUTO', 'ADMIN']),
});
export type ChecklistEntry = z.infer<typeof checklistEntrySchema>;
export type Checklist = Partial<Record<CheckItemId, ChecklistEntry>>;

/** Reads the stored JSON; an unknown item or a malformed entry is dropped (it then scores 0). */
export function parseChecklist(value: unknown): Checklist {
  const out: Checklist = {};
  if (typeof value !== 'object' || value === null) return out;
  for (const id of CHECK_ITEM_IDS) {
    const parsed = checklistEntrySchema.safeParse(
      (value as Record<string, unknown>)[id]
    );
    if (parsed.success) out[id] = parsed.data;
  }
  return out;
}

export type DuplicateKind = 'ID_HMAC' | 'BANK_HMAC' | 'WALLET' | 'FILE_HASH';

export interface DocIntegrityFlag {
  code:
    | 'PDF_EDITOR_PRODUCER'
    | 'COUNTRY_MISMATCH'
    | 'THAI_ID_CHECKSUM_INVALID'
    | 'DUPLICATE_WALLET'
    | 'DUPLICATE_ID_HMAC'
    | 'DUPLICATE_BANK_HMAC'
    | 'DUPLICATE_FILE_HASH';
  detail?: string;
}

export const DUPLICATE_FLAG_CODE: Record<
  DuplicateKind,
  DocIntegrityFlag['code']
> = {
  ID_HMAC: 'DUPLICATE_ID_HMAC',
  BANK_HMAC: 'DUPLICATE_BANK_HMAC',
  WALLET: 'DUPLICATE_WALLET',
  FILE_HASH: 'DUPLICATE_FILE_HASH',
};

export const HARD_GATES = [
  'EMAIL_VERIFIED',
  'PHONE_VERIFIED',
  'ID_DOCUMENT',
  'BANK_DOCUMENT',
  'PROOF_OF_ADDRESS',
  'BILL_WITHIN_90_DAYS',
  'PDPA_CONSENT',
  'MATCH_IDENTITY',
  'MATCH_BANK_HOLDER',
  'MATCH_ID_BANK',
  'NO_DUPLICATE_COLLISION',
] as const;
export type HardGate = (typeof HARD_GATES)[number];

export interface ScoringFacts {
  emailVerified: boolean;
  phoneVerified: boolean;
  hasIdDocument: boolean;
  hasBankDocument: boolean;
  hasProofOfAddress: boolean;
  utilityBillIssuedOn: Date;
  /** The bill's age is measured on the day the application was sent in. */
  submittedAt: Date;
  pdpaConsentAccepted: boolean;
  walletValid: boolean;
  /** Another account (open, approved or rejected application, or a reseller) uses the same value. */
  duplicateCollision: boolean;
  /** A PDF names an image editor in its metadata (soft flag). */
  pdfEditorFlagged: boolean;
  countryConsistency: CheckResult;
}

export interface ScoringOutcome {
  score: number;
  tier: ValidationTier;
  /** True only when no gate failed AND the three identity cross-checks were reviewed. */
  hardGatesPassed: boolean;
  failedGates: HardGate[];
  /** Cross-checks nobody has looked at yet: not a failure, but approval waits for them. */
  pendingGates: HardGate[];
  checklist: Checklist;
  version: string;
}

export const MAX_BILL_AGE_DAYS = 90;
const DAY_MS = 86_400_000;

/** Whole UTC days from the issue date to `on`. Negative = the bill is dated after `on`. */
export function billAgeDays(issuedOn: Date, on: Date): number {
  const day = (d: Date): number => Math.floor(d.getTime() / DAY_MS);
  return day(on) - day(issuedOn);
}

/** One day of slack ahead: a bill dated "today" east of UTC is still tomorrow in UTC. */
export function isBillDateAcceptable(issuedOn: Date, on: Date): boolean {
  const age = billAgeDays(issuedOn, on);
  return age >= -1 && age <= MAX_BILL_AGE_DAYS;
}

/**
 * The automatic lines are always rewritten from the facts. An admin line keeps what the admin set;
 * one the admin has not set gets its starting value.
 */
function resolveChecklist(facts: ScoringFacts, admin: Checklist): Checklist {
  const auto = (result: CheckResult): ChecklistEntry => ({
    result,
    source: 'AUTO',
  });
  const out: Checklist = {};
  for (const id of ADMIN_CHECK_ITEM_IDS) {
    const entry = admin[id];
    if (entry?.source === 'ADMIN') out[id] = entry;
    else out[id] = auto('PENDING');
  }
  if (out.countryConsistency?.source !== 'ADMIN') {
    out.countryConsistency = auto(facts.countryConsistency);
  }
  if (out.fileIntegrity?.source !== 'ADMIN') {
    // A flagged file waits for an admin to say it is clean; an unflagged one passes.
    out.fileIntegrity = auto(facts.pdfEditorFlagged ? 'PENDING' : 'PASS');
  }
  out.emailVerified = auto(facts.emailVerified ? 'PASS' : 'FAIL');
  out.phoneVerified = auto(facts.phoneVerified ? 'PASS' : 'PENDING');
  out.walletFormat = auto(facts.walletValid ? 'PASS' : 'FAIL');
  out.noDuplicates = auto(facts.duplicateCollision ? 'FAIL' : 'PASS');
  return out;
}

export function computeValidation(
  facts: ScoringFacts,
  adminChecklist: Checklist = {}
): ScoringOutcome {
  const checklist = resolveChecklist(facts, adminChecklist);
  const billOk = isBillDateAcceptable(
    facts.utilityBillIssuedOn,
    facts.submittedAt
  );

  let score = 0;
  for (const id of CHECK_ITEM_IDS) {
    const item = CHECK_ITEMS[id];
    const result = checklist[id]?.result;
    // an out-of-date bill earns nothing, whatever the admin ticked for name and address
    if (id === 'matchAddressBill' && (!billOk || !facts.hasProofOfAddress)) {
      continue;
    }
    if (result === 'PASS') score += item.points;
    else if (result === 'PARTIAL') score += item.partial ?? 0;
  }

  const failedGates: HardGate[] = [];
  const pendingGates: HardGate[] = [];
  const fail = (gate: HardGate, failed: boolean): void => {
    if (failed) failedGates.push(gate);
  };
  fail('EMAIL_VERIFIED', !facts.emailVerified);
  fail('PHONE_VERIFIED', !facts.phoneVerified);
  fail('ID_DOCUMENT', !facts.hasIdDocument);
  fail('BANK_DOCUMENT', !facts.hasBankDocument);
  fail('PROOF_OF_ADDRESS', !facts.hasProofOfAddress);
  fail('BILL_WITHIN_90_DAYS', !billOk);
  fail('PDPA_CONSENT', !facts.pdpaConsentAccepted);
  const pairs = [
    ['MATCH_IDENTITY', 'matchIdentity'],
    ['MATCH_BANK_HOLDER', 'matchBankHolder'],
    ['MATCH_ID_BANK', 'matchIdBank'],
  ] as const;
  for (const [gate, id] of pairs) {
    const result = checklist[id]?.result ?? 'PENDING';
    if (result === 'FAIL') failedGates.push(gate);
    else if (result === 'PENDING') pendingGates.push(gate);
  }
  fail('NO_DUPLICATE_COLLISION', facts.duplicateCollision);

  return {
    score,
    tier: validationTier(score, failedGates.length > 0),
    hardGatesPassed: failedGates.length === 0 && pendingGates.length === 0,
    failedGates,
    pendingGates,
    checklist,
    version: SCORING_VERSION,
  };
}

/** Any failed hard gate blocks, whatever the score. */
export function validationTier(
  score: number,
  anyGateFailed: boolean
): ValidationTier {
  if (anyGateFailed) return 'BLOCKED';
  if (score >= 85) return 'STRONG';
  if (score >= 70) return 'REVIEW';
  return 'HOLD';
}

// ── Thai national ID ───────────────────────────────────────────────────────

/** Thai digits to ASCII; spaces and dashes dropped. */
export function normalizeIdNumber(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0e50))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** The Mod-11 check digit of a 13-digit Thai national ID. It catches typos, not forgery. */
export function isValidThaiNationalId(raw: string): boolean {
  const digits = normalizeIdNumber(raw);
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(digits[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(digits[12]);
}

/**
 * A warning (never a refusal) for a Thai applicant whose all-digit number is not a valid national
 * ID. A number with letters is a passport and is left alone.
 */
export function thaiIdLooksWrong(country: string, idNumber: string): boolean {
  const normalized = normalizeIdNumber(idNumber);
  return (
    country === 'TH' &&
    /^\d+$/.test(normalized) &&
    !isValidThaiNationalId(normalized)
  );
}

// ── Country consistency ────────────────────────────────────────────────────

/** International dialling prefixes of the countries the form lists. */
export const DIAL_CODES: Record<string, string> = {
  TH: '66',
  MY: '60',
  VN: '84',
  ZA: '27',
  ID: '62',
  BR: '55',
  NG: '234',
  PH: '63',
  MX: '52',
  CL: '56',
  TR: '90',
  SG: '65',
  IN: '91',
  PK: '92',
  JP: '81',
  KR: '82',
  CN: '86',
  HK: '852',
  TW: '886',
  AE: '971',
  SA: '966',
  GB: '44',
  US: '1',
  CA: '1',
  AU: '61',
  NZ: '64',
  DE: '49',
  FR: '33',
  IT: '39',
  ES: '34',
};

/** Residence country against the phone's prefix. PENDING when the country is not in the table. */
export function phoneCountryCheck(
  country: string,
  e164Phone: string
): CheckResult {
  const dial = DIAL_CODES[country];
  if (!dial) return 'PENDING';
  return e164Phone.startsWith(`+${dial}`) ? 'PASS' : 'FAIL';
}

// ── PDF metadata ───────────────────────────────────────────────────────────

const PDF_EDITORS: ReadonlyArray<readonly [string, RegExp]> = [
  ['Photoshop', /photoshop/i],
  ['Canva', /\bcanva\b/i],
  ['GIMP', /\bgimp\b/i],
  ['iLovePDF', /i\s?love\s?pdf/i],
];

function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return out;
}

/** UTF-16 text (and its escaped form) reads as its ASCII letters once the zero bytes are gone. */
function plainText(value: string): string {
  return value
    .replace(/\\([0-7]{1,3})/g, (_, oct) =>
      String.fromCharCode(parseInt(oct, 8))
    )
    .replace(/\0/g, '');
}

function hexText(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  let out = '';
  for (let i = 0; i + 1 < clean.length; i += 2) {
    out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
  }
  return out.replace(/\0/g, '');
}

/**
 * Editors named by `/Producer` or `/Creator` (document information dictionary) or their XMP twins.
 * A soft flag only: a clean result proves nothing (metadata can be stripped, and a compressed
 * object stream is not opened), and a flag is not forgery (scanner apps and bank exports exist).
 */
export function inspectPdfEditors(bytes: Uint8Array): string[] {
  const text = latin1(bytes);
  const values: string[] = [];
  const literal = /\/(?:Producer|Creator)\s*\(((?:\\.|[^\\)]){0,500})\)/g;
  const hex = /\/(?:Producer|Creator)\s*<([0-9A-Fa-f\s]{0,1000})>/g;
  const xmp =
    /<(?:pdf:Producer|xmp:CreatorTool)>([^<]{0,500})<\/|(?:pdf:Producer|xmp:CreatorTool)="([^"]{0,500})"/g;
  for (const m of text.matchAll(literal)) values.push(plainText(m[1] ?? ''));
  for (const m of text.matchAll(hex)) values.push(hexText(m[1] ?? ''));
  for (const m of text.matchAll(xmp)) values.push(m[1] ?? m[2] ?? '');
  return PDF_EDITORS.filter(([, pattern]) =>
    values.some((value) => pattern.test(value))
  ).map(([name]) => name);
}
