/**
 * Reseller Agreement `.docx` auto-fill (pre-merge polish).
 *
 * The parameterized Word templates carry `{{token}}` placeholders: 18 in the v3.1 EN / TH pair (the
 * contract number, the Schedule A hash and the 16 Schedule A figures), 24 in the v3.3 pair (the
 * same plus six View Bonus v2 terms). This module fills them from a contract row so the admin
 * downloads a Draft that already shows the figures the system will enforce, and the Schedule A
 * SHA-256 on the page is the one the activation step checks. The template is chosen by the
 * contract's OWN version and language, so a v3.1 row never prints newer wording.
 *
 * No dependency: a `.docx` is a ZIP of XML parts, read and written here with `node:zlib` (Stored and
 * Deflate entries, CRC-32 verified on read and written on write, central directory and local headers
 * as Word, LibreOffice and macOS Preview expect them).
 *
 * Replacement rules:
 *  - a token Word split across several `<w:r>` / `<w:t>` runs is first re-joined into the run it
 *    starts in (inside one `<w:p>`), then every token is replaced by its XML-escaped value;
 *  - values come from `canonicalizeScheduleA()` (the same canonical form the hash is computed over):
 *    dates `YYYY-MM-DD` (the template already prints "(UTC, YYYY-MM-DD)" next to them), amounts and
 *    percentages as two-decimal strings WITHOUT unit (the template prints "USD" and "%"), countries as
 *    sorted ISO codes joined by ", ";
 *  - FAIL CLOSED: an unknown token, or any `{{` / `}}` left in any XML part of the result, throws.
 *
 * Pure module: no database, no `server-only`. Templates are read from `lib/reseller/templates/`.
 *
 * @module lib/reseller/agreement-docx
 */

import fs from 'node:fs';
import path from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

import {
  canonicalizeScheduleA,
  computeScheduleASha256,
  type AgreementLanguage,
  type AgreementTemplateVersion,
  type CanonicalScheduleA,
  type ScheduleATerms,
} from './agreement-template';

// ─── ZIP ────────────────────────────────────────────────────────────────────────────────────────

export interface ZipEntry {
  name: string;
  /** The uncompressed bytes. */
  data: Buffer;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
/** A fixed DOS timestamp (2026-01-01 00:00): the same inputs always give the same bytes. */
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

let crcTable: Uint32Array | null = null;

/** CRC-32 (IEEE 802.3) of `data`. */
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc =
      (crcTable[(crc ^ (data[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Bounds for a ZIP somebody uploaded (the templates shipped with the app need none). A bound that is
 * exceeded throws `ZipLimitError`, before or during inflation.
 */
export interface ZipLimits {
  /** Records in the central directory. */
  maxEntries: number;
  /** Uncompressed bytes of one entry. */
  maxEntryBytes: number;
  /** Uncompressed bytes of all entries read. */
  maxTotalBytes: number;
}

export class ZipLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipLimitError';
  }
}

/** Reads every file entry of a ZIP (Stored or Deflate); refuses anything it cannot verify. */
export function readZip(buffer: Buffer, limits?: ZipLimits): ZipEntry[] {
  // the end-of-central-directory record sits in the last 22 + 65535 bytes
  const floor = Math.max(0, buffer.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= floor; i -= 1) {
    if (buffer.readUInt32LE(i) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive (no end record)');

  const total = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  if (total === 0xffff || offset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported');
  }
  if (limits && total > limits.maxEntries) {
    throw new ZipLimitError('The ZIP has too many entries');
  }

  const entries: ZipEntry[] = [];
  let inflated = 0;
  for (let i = 0; i < total; i += 1) {
    if (buffer.readUInt32LE(offset) !== SIG_CENTRAL) {
      throw new Error('Corrupt ZIP central directory');
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;

    if (flags & 0x1) throw new Error(`Encrypted ZIP entry: ${name}`);
    if (buffer.readUInt32LE(localOffset) !== SIG_LOCAL) {
      throw new Error(`Corrupt ZIP local header: ${name}`);
    }
    const dataStart =
      localOffset +
      30 +
      buffer.readUInt16LE(localOffset + 26) +
      buffer.readUInt16LE(localOffset + 28);
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);
    if (raw.length !== compressedSize) {
      throw new Error(`Truncated ZIP entry: ${name}`);
    }

    if (name.endsWith('/')) continue; // a directory entry carries no file
    if (limits) {
      inflated += size;
      if (size > limits.maxEntryBytes || inflated > limits.maxTotalBytes) {
        throw new ZipLimitError(`ZIP entry is too large: ${name}`);
      }
      if (method === 0 && raw.length !== size) {
        throw new Error(`ZIP entry fails its checksum: ${name}`);
      }
    }

    let data: Buffer;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) {
      // the declared size is only a claim: never inflate past it
      data = inflateRawSync(
        raw,
        limits ? { maxOutputLength: Math.max(size, 1) } : {}
      );
    } else throw new Error(`Unsupported ZIP method ${method}: ${name}`);

    if (data.length !== size || crc32(data) !== crc) {
      throw new Error(`ZIP entry fails its checksum: ${name}`);
    }
    entries.push({ name, data });
  }
  return entries;
}

/** Writes a ZIP with Deflate (or Stored when that is smaller), CRC-32 and a central directory. */
export function writeZip(entries: readonly ZipEntry[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const crc = crc32(entry.data);
    const deflated = deflateRawSync(entry.data);
    const stored = deflated.length >= entry.data.length;
    const body = stored ? entry.data : deflated;
    const method = stored ? 0 : 8;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, body);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(SIG_CENTRAL, 0);
    dir.writeUInt16LE(20, 4); // version made by
    dir.writeUInt16LE(20, 6); // version needed
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(method, 10);
    dir.writeUInt16LE(DOS_TIME, 12);
    dir.writeUInt16LE(DOS_DATE, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(body.length, 20);
    dir.writeUInt32LE(entry.data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);

    offset += local.length + name.length + body.length;
  }

  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_EOCD, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuffer, end]);
}

// ─── placeholders ───────────────────────────────────────────────────────────────────────────────

const V31_PLACEHOLDERS = [
  'contractNumber',
  'scheduleASha256',
  'startDate',
  'endDate',
  'wholesalePriceUsd',
  'retailPriceUsd',
  'codeDurationDays',
  'initialBatchSize',
  'maxUnpaidCodes',
  'pendingCodeTtlDays',
  'remittanceSlaHours',
  'viewBonusRatePer1kUsd',
  'viewBonusCapUsd',
  'viewBonusWindowDays',
  'minGeoSharePct',
  'eligibleCountries',
  'governingJurisdiction',
  'localCourtVenue',
] as const;

/** v3.3 also prints these; payout timing and evidence type are fixed in its wording. */
const V33_EXTRA_PLACEHOLDERS = [
  'allowedPlatforms',
  'bonusGeoMode',
  'bonusGeoPlatforms',
  'viewBonusGraceDays',
  'maxBonusVideosPerContract',
  'bonusMinPayoutUsd',
] as const;

/** Versions that have a bundled template (`v3.2` is reserved and has none). */
export type TemplatedAgreementVersion = Exclude<
  AgreementTemplateVersion,
  'v3.2'
>;

export type AgreementPlaceholder =
  | (typeof V31_PLACEHOLDERS)[number]
  | (typeof V33_EXTRA_PLACEHOLDERS)[number];

/** The placeholders of each version's templates. */
export const AGREEMENT_PLACEHOLDERS: Record<
  TemplatedAgreementVersion,
  readonly AgreementPlaceholder[]
> = {
  'v3.1': V31_PLACEHOLDERS,
  'v3.3': [...V31_PLACEHOLDERS, ...V33_EXTRA_PLACEHOLDERS],
};

/** The values of one contract: its version's placeholders, no others. */
export type AgreementValues = Record<
  (typeof V31_PLACEHOLDERS)[number],
  string
> &
  Partial<Record<(typeof V33_EXTRA_PLACEHOLDERS)[number], string>>;

type V33Values = Record<(typeof V33_EXTRA_PLACEHOLDERS)[number], string>;

/** The template files of each version and language (bundled in `lib/reseller/templates/`). */
export const AGREEMENT_TEMPLATE_FILES: Record<
  TemplatedAgreementVersion,
  Record<AgreementLanguage, string>
> = {
  'v3.1': {
    EN: 'DavinTrade_LLC_Reseller_Agreement_EN-v3.docx',
    TH: 'DavinTrade_LLC_Reseller_Agreement_TH-v3.docx',
  },
  'v3.3': {
    EN: 'DavinTrade_LLC_Reseller_Agreement_EN-v3.3.docx',
    TH: 'DavinTrade_LLC_Reseller_Agreement_TH-v3.3.docx',
  },
};

function templatedVersion(version: string): TemplatedAgreementVersion {
  if (version !== 'v3.1' && version !== 'v3.3') {
    throw new Error(`No agreement template for version ${version}`);
  }
  return version;
}

const PLATFORM_NAMES: Record<string, string> = {
  TIKTOK: 'TikTok',
  INSTAGRAM_REELS: 'Instagram Reels',
  FACEBOOK_REELS: 'Facebook Reels',
  YOUTUBE_SHORTS: 'YouTube Shorts',
  X: 'X',
};

const NO_LIMIT: Record<AgreementLanguage, string> = {
  EN: 'Unlimited',
  TH: 'ไม่จำกัด',
};

/**
 * The six extra values of v3.3. Its wording states monthly payment and screen recording evidence,
 * so a row saying otherwise is refused rather than printed under a sentence that is not true.
 */
function v33Values(c: CanonicalScheduleA): V33Values {
  if (
    c.bonusPayoutTerms !== 'MONTHLY_5TH_BY_10TH' ||
    c.bonusEvidenceMode !== 'VIDEO_RECORDING' ||
    c.viewBonusGraceDays === null
  ) {
    throw new Error(
      'These terms do not match the v3.3 wording (monthly payout, screen recording, claim deadline)'
    );
  }
  const names = (list: string[] | undefined): string =>
    (list ?? []).map((p) => PLATFORM_NAMES[p] ?? p).join(', ');
  return {
    allowedPlatforms: names(c.allowedPlatforms),
    bonusGeoMode: c.bonusGeoMode as string,
    bonusGeoPlatforms: names(c.bonusGeoPlatforms),
    viewBonusGraceDays: String(c.viewBonusGraceDays),
    maxBonusVideosPerContract:
      c.maxBonusVideosPerContract === null
        ? NO_LIMIT[c.agreementLanguage]
        : String(c.maxBonusVideosPerContract),
    bonusMinPayoutUsd: c.bonusMinPayoutUsd as string,
  };
}

const TOKEN = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;
// XML 1.0 forbids these control characters in text
const XML_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

/** `& < > " '` -> entities. Refuses characters XML cannot carry. */
export function escapeXml(value: string): string {
  if (XML_FORBIDDEN.test(value)) {
    throw new Error(
      'A value holds a control character a Word file cannot carry'
    );
  }
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** The text values for a contract: Schedule A in canonical form plus the number and the hash. */
export function buildAgreementValues(
  contractNumber: string,
  terms: ScheduleATerms
): AgreementValues {
  const c = canonicalizeScheduleA(terms);
  const version = templatedVersion(c.agreementTemplateVersion);
  const number = contractNumber.trim();
  if (number === '') throw new Error('The contract number is empty');
  return {
    ...(version === 'v3.3' ? v33Values(c) : {}),
    contractNumber: number,
    scheduleASha256: computeScheduleASha256(terms),
    startDate: c.startDate.slice(0, 10),
    endDate: c.endDate.slice(0, 10),
    wholesalePriceUsd: c.wholesalePriceUsd,
    retailPriceUsd: c.retailPriceUsd,
    codeDurationDays: String(c.codeDurationDays),
    initialBatchSize: String(c.initialBatchSize),
    maxUnpaidCodes: String(c.maxUnpaidCodes),
    pendingCodeTtlDays: String(c.pendingCodeTtlDays),
    remittanceSlaHours: String(c.remittanceSlaHours),
    viewBonusRatePer1kUsd: c.viewBonusRatePer1kUsd,
    viewBonusCapUsd: c.viewBonusCapUsd,
    viewBonusWindowDays: String(c.viewBonusWindowDays),
    minGeoSharePct: c.minGeoSharePct,
    eligibleCountries: c.eligibleCountries.join(', '),
    governingJurisdiction: c.governingJurisdiction,
    localCourtVenue: c.localCourtVenue,
  };
}

// ─── XML ────────────────────────────────────────────────────────────────────────────────────────

const PARAGRAPH = /<w:p(?=[\s>])[^>]*>[\s\S]*?<\/w:p>/g;
const TEXT_NODE = /<w:t(\s[^>]*)?>([^<]*)<\/w:t>/g;

interface TextNode {
  /** Offset of the node's text inside the paragraph string. */
  start: number;
  end: number;
  text: string;
}

/**
 * Re-joins a `{{token}}` that Word split across runs: the whole token ends up in the text node it
 * starts in, the characters it took from the following nodes are removed from them. Formatting of
 * the first run wins. A paragraph with no split token is returned untouched.
 */
export function coalesceSplitTokens(paragraph: string): string {
  const nodes: TextNode[] = [];
  for (const m of paragraph.matchAll(TEXT_NODE)) {
    const text = m[2] ?? '';
    const start = (m.index ?? 0) + m[0].indexOf('>') + 1;
    nodes.push({ start, end: start + text.length, text });
  }
  if (nodes.length < 2) return paragraph;

  const joined = nodes.map((n) => n.text).join('');
  // node index of every character of `joined`
  const owner: number[] = [];
  nodes.forEach((n, i) => {
    for (let k = 0; k < n.text.length; k += 1) owner.push(i);
  });

  const texts = nodes.map((n) => n.text);
  const edits: Array<{ from: number; to: number; node: number }> = [];
  for (const m of joined.matchAll(TOKEN)) {
    const from = m.index ?? 0;
    const to = from + m[0].length;
    const first = owner[from] as number;
    const last = owner[to - 1] as number;
    if (first !== last) edits.push({ from, to, node: first });
  }
  if (edits.length === 0) return paragraph;

  // per-node character ranges to delete, and the canonical token to put in the first node
  const removals = new Map<number, Array<[number, number]>>();
  const insertions = new Map<number, Array<[number, string]>>();
  const nodeOffset: number[] = [];
  let running = 0;
  nodes.forEach((n, i) => {
    nodeOffset[i] = running;
    running += n.text.length;
  });
  for (const edit of edits) {
    const token = joined.slice(edit.from, edit.to).replace(/\s+/g, '');
    for (let i = edit.node; i <= (owner[edit.to - 1] as number); i += 1) {
      const nodeStart = nodeOffset[i] as number;
      const nodeEnd = nodeStart + (nodes[i] as TextNode).text.length;
      const a = Math.max(edit.from, nodeStart) - nodeStart;
      const b = Math.min(edit.to, nodeEnd) - nodeStart;
      if (b > a) {
        const list = removals.get(i) ?? [];
        list.push([a, b]);
        removals.set(i, list);
      }
    }
    const at = edit.from - (nodeOffset[edit.node] as number);
    const list = insertions.get(edit.node) ?? [];
    list.push([at, token]);
    insertions.set(edit.node, list);
  }

  const rebuilt = texts.map((original, i) => {
    const cut = removals.get(i);
    const put = insertions.get(i);
    if (!cut && !put) return original;
    // mark characters to drop, then splice the tokens in from the right
    const chars = original.split('');
    const keep = chars.map(() => true);
    for (const [a, b] of cut ?? [])
      for (let k = a; k < b; k += 1) keep[k] = false;
    let out = '';
    const inserts = new Map<number, string>();
    for (const [at, token] of put ?? []) inserts.set(at, token);
    for (let k = 0; k <= chars.length; k += 1) {
      const token = inserts.get(k);
      if (token) out += token;
      if (k < chars.length && keep[k]) out += chars[k];
    }
    return out;
  });

  // write the nodes back, last to first, so earlier offsets stay valid
  let result = paragraph;
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i] as TextNode;
    if (rebuilt[i] === node.text) continue;
    result =
      result.slice(0, node.start) +
      (rebuilt[i] as string) +
      result.slice(node.end);
  }
  // a text node with leading or trailing blanks needs xml:space="preserve"
  return result.replace(
    TEXT_NODE,
    (whole, attrs: string | undefined, text: string) =>
      /^\s|\s$/.test(text) && !/xml:space=/.test(attrs ?? '')
        ? `<w:t xml:space="preserve"${attrs ?? ''}>${text}</w:t>`
        : whole
  );
}

/** Fills one XML part: re-join split tokens, then replace every token by its escaped value. */
export function fillXmlPart(xml: string, values: AgreementValues): string {
  const joined = xml.replace(PARAGRAPH, (paragraph) =>
    /[{}]/.test(paragraph) ? coalesceSplitTokens(paragraph) : paragraph
  );
  return joined.replace(TOKEN, (_whole, name: string) => {
    const value = Object.prototype.hasOwnProperty.call(values, name)
      ? values[name as AgreementPlaceholder]
      : undefined;
    if (value === undefined) {
      throw new Error(
        `Unknown placeholder {{${name}}} in the agreement template`
      );
    }
    return escapeXml(value);
  });
}

const XML_PART = /\.(xml|rels)$/i;

/** Throws when any XML part of the document still holds a `{{` or `}}`. */
export function assertNoPlaceholders(entries: readonly ZipEntry[]): void {
  for (const entry of entries) {
    if (!XML_PART.test(entry.name)) continue;
    const text = entry.data.toString('utf8');
    if (text.includes('{{') || text.includes('}}')) {
      throw new Error(`An unreplaced placeholder is left in ${entry.name}`);
    }
  }
}

/** The placeholders (distinct, in order of appearance) a template holds, split ones included. */
export function listPlaceholders(entries: readonly ZipEntry[]): string[] {
  const found = new Set<string>();
  for (const entry of entries) {
    if (!/^word\/[^/]+\.xml$/i.test(entry.name)) continue;
    const xml = entry.data
      .toString('utf8')
      .replace(PARAGRAPH, (p) => (/[{}]/.test(p) ? coalesceSplitTokens(p) : p));
    for (const m of xml.matchAll(TOKEN)) found.add(m[1] as string);
  }
  return [...found];
}

// ─── the generator ──────────────────────────────────────────────────────────────────────────────

/** Fills a template buffer. Pure: no file access. */
export function fillAgreementDocx(
  template: Buffer,
  values: AgreementValues
): Buffer {
  const entries = readZip(template);
  const filled = entries.map((entry) =>
    /^word\/[^/]+\.xml$/i.test(entry.name)
      ? {
          name: entry.name,
          data: Buffer.from(
            fillXmlPart(entry.data.toString('utf8'), values),
            'utf8'
          ),
        }
      : entry
  );
  assertNoPlaceholders(filled);
  return writeZip(filled);
}

/** Loads the bundled template of a version and language. */
export function loadAgreementTemplate(
  version: string,
  language: AgreementLanguage
): Buffer {
  const file = AGREEMENT_TEMPLATE_FILES[templatedVersion(version)][language];
  if (!file) throw new Error(`No agreement template for ${String(language)}`);
  return fs.readFileSync(
    path.join(process.cwd(), 'lib', 'reseller', 'templates', file)
  );
}

export interface DraftAgreement {
  buffer: Buffer;
  filename: string;
}

/**
 * The filled Draft `.docx` of a contract: terms from its stored row, number and hash derived from
 * them. Throws on anything off (unknown language, a figure Schedule A refuses, a placeholder left).
 */
export function generateDraftAgreement(input: {
  contractNumber: string;
  terms: ScheduleATerms;
}): DraftAgreement {
  const values = buildAgreementValues(input.contractNumber, input.terms);
  const buffer = fillAgreementDocx(
    loadAgreementTemplate(
      input.terms.agreementTemplateVersion.trim(),
      input.terms.agreementLanguage
    ),
    values
  );
  const safeNumber = values.contractNumber.replace(/[^A-Za-z0-9._-]/g, '_');
  return {
    buffer,
    filename: `DavinTrade_Reseller_Agreement_${safeNumber}_${input.terms.agreementLanguage}.docx`,
  };
}
