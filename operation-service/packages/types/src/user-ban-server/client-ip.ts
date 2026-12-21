/**
 * Hardened client-IP resolver (design v1.2 UB-F1, order UB1-6). Node only: it uses `node:net`.
 *
 * A pure function. It states WHICH header is trusted on each surface through a named profile, takes
 * the address from that header only, validates it, normalises it and reports where it came from and
 * whether it can be trusted. Nothing calls it yet; the five existing helpers are not touched.
 *
 * Trust rules:
 * - Only the headers a profile names are read. A header the profile does not name is ignored.
 * - A header holds a chain (`client, proxy1, proxy2`). The LEFT entries are client-controlled when a
 *   proxy appends instead of overwriting, so the RIGHTMOST entry is used: it is the one the
 *   outermost trusted proxy wrote. Where that proxy overwrites the header, the chain has one entry
 *   and both readings are the same.
 * - An unusable rightmost entry (garbage, `unknown`, empty) makes the header unusable. The resolver
 *   never falls back to an entry further left.
 * - Addresses must pass `net.isIP`; ports and brackets are stripped; IPv4-mapped IPv6 becomes IPv4;
 *   IPv6 is written in its canonical compressed form so one address has one hash.
 * - `trusted` is true only for a profile that trusts its headers, a public address, and trusted
 *   headers that do not disagree with each other.
 *
 * The profile of each surface is decided by the UB-V1 check recorded in the UB-1 order.
 */

// TypeScript 6 includes no @types package on its own: this subpath needs Node's types.
/// <reference types="node" />

import { isIP } from 'node:net';

export interface ClientIpProfile {
  readonly name: ClientIpProfileName;
  /** Headers to read, highest priority first. Lower-case. */
  readonly headers: readonly string[];
  /** False reports every address as untrusted (the unknown-surface default). */
  readonly trustsHeaders: boolean;
}

export type ClientIpProfileName = 'vercel' | 'railway' | 'untrusted';

/**
 * Vercel functions: Vercel overwrites `x-forwarded-for` and sets `x-real-ip` and
 * `x-vercel-forwarded-for` to the same address (Vercel request-header documentation). The Vercel
 * header is preferred because it is not rewritten by a proxy placed in front.
 */
export const CLIENT_IP_PROFILE_VERCEL: ClientIpProfile = {
  name: 'vercel',
  headers: ['x-vercel-forwarded-for', 'x-forwarded-for', 'x-real-ip'],
  trustsHeaders: true,
};

/**
 * Railway edge: the documented client-address header is `x-real-ip`. Whether the edge overwrites a
 * client-sent `x-real-ip` and what it does to `x-forwarded-for` is NOT documented, so this profile
 * is defined but is not assigned to a surface until that is proven (UB-V1 follow-up).
 */
export const CLIENT_IP_PROFILE_RAILWAY: ClientIpProfile = {
  name: 'railway',
  headers: ['x-real-ip'],
  trustsHeaders: true,
};

/** Unknown or unproven surface: report an address if one is there, but never as trusted. */
export const CLIENT_IP_PROFILE_UNTRUSTED: ClientIpProfile = {
  name: 'untrusted',
  headers: ['x-real-ip', 'x-forwarded-for'],
  trustsHeaders: false,
};

export const CLIENT_IP_PROFILES: Readonly<
  Record<ClientIpProfileName, ClientIpProfile>
> = {
  vercel: CLIENT_IP_PROFILE_VERCEL,
  railway: CLIENT_IP_PROFILE_RAILWAY,
  untrusted: CLIENT_IP_PROFILE_UNTRUSTED,
};

export type ClientIpReason =
  | 'ok'
  | 'no_header'
  | 'invalid'
  | 'non_public'
  | 'conflict'
  | 'untrusted_profile';

export interface ResolvedClientIp {
  /** Canonical address, or null when no usable address was found. */
  readonly ip: string | null;
  /** The header the address came from, or null. */
  readonly source: string | null;
  readonly trusted: boolean;
  readonly reason: ClientIpReason;
}

/** Anything that can look up a header: `Headers`, a Next.js `ReadonlyHeaders`, or a plain object. */
export type HeaderSource =
  | { get(name: string): string | null | undefined }
  | Readonly<Record<string, string | readonly string[] | undefined>>;

const MAX_HEADER_CHARS = 4096;

function readHeader(headers: HeaderSource, name: string): string | null {
  const getter = (headers as { get?: unknown }).get;
  if (typeof getter === 'function') {
    const value = (
      headers as { get(n: string): string | null | undefined }
    ).get(name);
    return typeof value === 'string' ? value : null;
  }
  const bag = headers as Readonly<
    Record<string, string | readonly string[] | undefined>
  >;
  let found: string | readonly string[] | undefined = bag[name];
  if (found === undefined) {
    const lower = Object.keys(bag).find((key) => key.toLowerCase() === name);
    found = lower === undefined ? undefined : bag[lower];
  }
  if (Array.isArray(found)) {
    return (found as readonly string[]).join(',');
  }
  return typeof found === 'string' ? found : null;
}

// ---------------------------------------------------------------- address parsing

function parseIpv4(text: string): number[] | null {
  const parts = text.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const out: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) {
      return null;
    }
    const n = Number(part);
    if (n > 255) {
      return null;
    }
    out.push(n);
  }
  return out;
}

/** Eight 16-bit groups, or null. Accepts `::` and an embedded IPv4 tail. */
function parseIpv6(text: string): number[] | null {
  if (text.includes('%') || !text.includes(':')) {
    return null;
  }
  let head = text;
  let tail4: number[] | null = null;
  const lastColon = text.lastIndexOf(':');
  const lastPart = text.slice(lastColon + 1);
  if (lastPart.includes('.')) {
    tail4 = parseIpv4(lastPart);
    if (!tail4) {
      return null;
    }
    head = `${text.slice(0, lastColon + 1)}0:0`;
  }

  const doubles = head.split('::');
  if (doubles.length > 2) {
    return null;
  }
  const toGroups = (s: string): number[] | null => {
    if (s === '') {
      return [];
    }
    const out: number[] = [];
    for (const g of s.split(':')) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) {
        return null;
      }
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const left = toGroups(doubles[0] ?? '');
  const right = doubles.length === 2 ? toGroups(doubles[1] ?? '') : [];
  if (!left || !right) {
    return null;
  }
  let groups: number[];
  if (doubles.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) {
      return null;
    }
    groups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    groups = left;
  }
  if (groups.length !== 8) {
    return null;
  }
  if (tail4) {
    groups[6] = (tail4[0]! << 8) | tail4[1]!;
    groups[7] = (tail4[2]! << 8) | tail4[3]!;
  }
  return groups;
}

function formatIpv6(groups: readonly number[]): string {
  // RFC 5952: compress the longest run of two or more zero groups (the first, if tied).
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] === 0) {
      let j = i;
      while (j < 8 && groups[j] === 0) {
        j += 1;
      }
      if (j - i > bestLen) {
        bestStart = i;
        bestLen = j - i;
      }
      i = j;
    } else {
      i += 1;
    }
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) {
    return hex.join(':');
  }
  const before = hex.slice(0, bestStart).join(':');
  const after = hex.slice(bestStart + bestLen).join(':');
  return `${before}::${after}`;
}

interface ParsedIp {
  readonly family: 4 | 6;
  readonly ip: string;
  /** 4 bytes for IPv4, 8 groups for IPv6. */
  readonly parts: readonly number[];
}

/**
 * Removes leading and trailing double quotes in one linear pass. The header value is attacker
 * controlled, so this avoids a regex such as `/^"+|"+$/g`, which backtracks quadratically on a long
 * run of quotes (CodeQL: polynomial regular expression on uncontrolled data).
 */
function stripQuotes(value: string): string {
  const quote = 34; // '"'
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) === quote) {
    start += 1;
  }
  while (end > start && value.charCodeAt(end - 1) === quote) {
    end -= 1;
  }
  return value.slice(start, end);
}

/** Strips brackets, a port and surrounding quotes, then validates and canonicalises. */
export function parseClientIp(input: string): ParsedIp | null {
  let text = stripQuotes(input.trim());
  if (text === '' || text.length > 64 || !/^[0-9a-zA-Z.:[\]%]+$/.test(text)) {
    return null;
  }
  const bracket = /^\[([^\]]+)\](?::[0-9]{1,5})?$/.exec(text);
  if (bracket) {
    text = bracket[1] ?? '';
  } else if (/^[0-9.]+:[0-9]{1,5}$/.test(text)) {
    text = text.slice(0, text.lastIndexOf(':'));
  }
  if (text.includes('%') || isIP(text) === 0) {
    return null;
  }

  const v4 = parseIpv4(text);
  if (v4) {
    return { family: 4, ip: v4.join('.'), parts: v4 };
  }
  const groups = parseIpv6(text);
  if (!groups) {
    return null;
  }
  // IPv4-mapped (::ffff:a.b.c.d) is the IPv4 address.
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const bytes = [
      groups[6]! >> 8,
      groups[6]! & 255,
      groups[7]! >> 8,
      groups[7]! & 255,
    ];
    return { family: 4, ip: bytes.join('.'), parts: bytes };
  }
  return { family: 6, ip: formatIpv6(groups), parts: groups };
}

/** The canonical form of a valid address (IPv4-mapped becomes IPv4), or null. */
export function normalizeIp(input: string): string | null {
  return parseClientIp(input)?.ip ?? null;
}

// ---------------------------------------------------------------- public or not

/**
 * False for addresses that cannot be a real remote client: unspecified, loopback, private, shared
 * (CGNAT), link-local, multicast and reserved. The three documentation ranges (192.0.2.0/24,
 * 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32) are deliberately treated as public so tests and
 * documents can use them; real traffic never carries them.
 */
export function isPublicIp(input: string): boolean {
  const parsed = parseClientIp(input);
  if (!parsed) {
    return false;
  }
  if (parsed.family === 4) {
    const [a, b, c] = parsed.parts as [number, number, number, number];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 0 && c === 0) return false;
    if (a === 192 && b === 168) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a >= 224) return false;
    return true;
  }
  const g = parsed.parts;
  const allZeroButLast = g.slice(0, 7).every((x) => x === 0);
  if (allZeroButLast && (g[7] === 0 || g[7] === 1)) return false;
  const first = g[0]!;
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  if (first === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return false; // 100::/64 discard
  return true;
}

// ---------------------------------------------------------------- the resolver

function rightmostEntry(value: string): string | null {
  if (value.length === 0 || value.length > MAX_HEADER_CHARS) {
    return null;
  }
  const entries = value.split(',');
  return entries[entries.length - 1] ?? null;
}

/**
 * Resolves the client address for a surface. Never throws.
 *
 * Reads the profile's headers in order. The first header that yields a valid address wins and is
 * reported in `source`. If a later profile header also yields a valid address that is different,
 * the headers disagree and the result is `trusted: false` with reason `conflict`. A profile that
 * does not trust its headers reports `trusted: false` with reason `untrusted_profile`.
 */
export function resolveClientIp(
  headers: HeaderSource | null | undefined,
  profile: ClientIpProfile
): ResolvedClientIp {
  if (!headers) {
    return { ip: null, source: null, trusted: false, reason: 'no_header' };
  }

  let sawHeader = false;
  let first: { ip: string; source: string } | null = null;
  let conflict = false;

  for (const name of profile.headers) {
    const raw = readHeader(headers, name);
    if (raw === null || raw.trim() === '') {
      continue;
    }
    sawHeader = true;
    const entry = rightmostEntry(raw);
    const parsed = entry === null ? null : parseClientIp(entry);
    if (!parsed) {
      continue;
    }
    if (!first) {
      first = { ip: parsed.ip, source: name };
    } else if (first.ip !== parsed.ip) {
      conflict = true;
    }
  }

  if (!first) {
    return {
      ip: null,
      source: null,
      trusted: false,
      reason: sawHeader ? 'invalid' : 'no_header',
    };
  }
  if (!profile.trustsHeaders) {
    return {
      ip: first.ip,
      source: first.source,
      trusted: false,
      reason: 'untrusted_profile',
    };
  }
  if (conflict) {
    return {
      ip: first.ip,
      source: first.source,
      trusted: false,
      reason: 'conflict',
    };
  }
  if (!isPublicIp(first.ip)) {
    return {
      ip: first.ip,
      source: first.source,
      trusted: false,
      reason: 'non_public',
    };
  }
  return { ip: first.ip, source: first.source, trusted: true, reason: 'ok' };
}

// ---------------------------------------------------------------- prefixes

/**
 * The /24 network of an IPv4 address (`a.b.c.0/24`), or null for anything else. An IPv4-mapped
 * IPv6 address counts as IPv4.
 */
export function ipv4Prefix24(input: string): string | null {
  const parsed = parseClientIp(input);
  if (!parsed || parsed.family !== 4) {
    return null;
  }
  const [a, b, c] = parsed.parts as [number, number, number, number];
  return `${a}.${b}.${c}.0/24`;
}

/** The /48 network of an IPv6 address (`x:y:z::/48`), or null for anything else. */
export function ipv6Prefix48(input: string): string | null {
  const parsed = parseClientIp(input);
  if (!parsed || parsed.family !== 6) {
    return null;
  }
  const g = parsed.parts;
  return `${formatIpv6([g[0]!, g[1]!, g[2]!, 0, 0, 0, 0, 0])}/48`;
}

/** The prefix the denylist uses: /24 for IPv4, /48 for IPv6 (design §12.3), or null. */
export function ipPrefix(input: string): string | null {
  return ipv4Prefix24(input) ?? ipv6Prefix48(input);
}
