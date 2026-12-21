/**
 * The user-ban key ring (design v1.2 §15.3, S5). Node only: it uses `node:crypto`.
 *
 * One secret, `UB_KEYRING`, holds versioned keys:
 *   { "active": "k1", "keys": { "k1": "<base64 of 32 random bytes>" } }
 * Purpose keys are derived from each master key with HKDF-SHA-256 (`info` = `ub:id:v1`,
 * `ub:ticket:v1`, `ub:cookie:v1`). Every hash, ticket and cookie records the key id it was made
 * with, so a key can rotate without losing the denylist: matching tries every known key id.
 *
 * Rules this module keeps:
 * - It never reads `process.env`. The caller passes the environment (`parseKeyring(process.env)`).
 * - It fails closed. A missing, malformed or short key throws `UbKeyringError`.
 * - Error messages are fixed text. They never contain a key, a fragment of one, or the input
 *   (the original parser error is dropped on purpose: `JSON.parse` quotes the input).
 * - The master keys live in private fields: the object does not serialise or print them.
 */

// TypeScript 6 includes no @types package on its own: this subpath needs Node's types.
/// <reference types="node" />

import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/** The environment variable that holds the key ring. */
export const UB_KEYRING_ENV = 'UB_KEYRING';

export const UB_KEY_PURPOSES = ['id', 'ticket', 'cookie'] as const;

export type UbKeyPurpose = (typeof UB_KEY_PURPOSES)[number];

const HKDF_INFO: Readonly<Record<UbKeyPurpose, string>> = {
  id: 'ub:id:v1',
  ticket: 'ub:ticket:v1',
  cookie: 'ub:cookie:v1',
};

const MASTER_KEY_BYTES = 32;
const MAX_KEYS = 16;
// No dots: the device cookie is `<id>.<kid>.<mac>`.
const KID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const COOKIE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export type UbKeyringErrorCode =
  | 'MISSING'
  | 'MALFORMED'
  | 'INVALID_KEY'
  | 'UNKNOWN_KID'
  | 'UNKNOWN_PURPOSE'
  | 'INVALID_INPUT';

const MESSAGES: Readonly<Record<UbKeyringErrorCode, string>> = {
  MISSING: 'UB_KEYRING is not set',
  MALFORMED: 'UB_KEYRING is not a valid key ring document',
  INVALID_KEY: 'UB_KEYRING holds a key that is not 32 bytes of base64',
  UNKNOWN_KID: 'key id is not in the key ring',
  UNKNOWN_PURPOSE: 'key purpose is not allowed',
  INVALID_INPUT: 'input is not valid for this operation',
};

/** Thrown for every key-ring failure. The message is fixed text; read `code` to tell them apart. */
export class UbKeyringError extends Error {
  readonly code: UbKeyringErrorCode;

  constructor(code: UbKeyringErrorCode) {
    super(MESSAGES[code]);
    this.name = 'UbKeyringError';
    this.code = code;
  }
}

export interface UbHashed {
  readonly kid: string;
  /** Lower-case hex HMAC-SHA-256. */
  readonly hash: string;
}

export type UbCookieVerification =
  | { readonly ok: true; readonly id: string; readonly kid: string }
  | {
      readonly ok: false;
      readonly reason: 'malformed' | 'unknown_kid' | 'bad_mac';
    };

function decodeMasterKey(text: unknown): Buffer {
  if (
    typeof text !== 'string' ||
    text.length === 0 ||
    !BASE64_PATTERN.test(text)
  ) {
    throw new UbKeyringError('INVALID_KEY');
  }
  const bytes = Buffer.from(text, 'base64');
  // A strict round trip rejects stray characters and wrong padding.
  const canonical = bytes.toString('base64');
  if (
    bytes.length !== MASTER_KEY_BYTES ||
    canonical.replace(/=+$/, '') !== text.replace(/=+$/, '')
  ) {
    throw new UbKeyringError('INVALID_KEY');
  }
  return bytes;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class UbKeyring {
  readonly activeKid: string;
  readonly kids: readonly string[];

  readonly #masters: ReadonlyMap<string, Buffer>;
  readonly #derived = new Map<string, Buffer>();

  constructor(activeKid: string, masters: ReadonlyMap<string, Buffer>) {
    this.activeKid = activeKid;
    this.#masters = masters;
    // Active key first, so candidates are tried in the order most rows were made with.
    this.kids = [
      activeKid,
      ...[...masters.keys()].filter((kid) => kid !== activeKid),
    ];
  }

  /**
   * The purpose key for `kid` (default: the active key id), HKDF-SHA-256 with an empty salt.
   * Unknown purposes and unknown key ids are refused.
   */
  derive(purpose: UbKeyPurpose, kid: string = this.activeKid): Buffer {
    if (!(UB_KEY_PURPOSES as readonly string[]).includes(purpose)) {
      throw new UbKeyringError('UNKNOWN_PURPOSE');
    }
    const master = this.#masters.get(kid);
    if (!master) {
      throw new UbKeyringError('UNKNOWN_KID');
    }
    const cacheKey = `${purpose}\u0000${kid}`;
    const cached = this.#derived.get(cacheKey);
    if (cached) {
      return Buffer.from(cached);
    }
    const okm = Buffer.from(
      hkdfSync('sha256', master, Buffer.alloc(0), HKDF_INFO[purpose], 32)
    );
    this.#derived.set(cacheKey, okm);
    return Buffer.from(okm);
  }

  hasKid(kid: string): boolean {
    return this.#masters.has(kid);
  }

  /** HMAC of an identifier under the active key. Callers prefix the value with its kind. */
  hmacIdentifier(value: string): UbHashed {
    return this.#hmacIdentifierWith(value, this.activeKid);
  }

  /** One hash per known key id (active first), for matching rows made before a rotation. */
  hmacCandidates(value: string): UbHashed[] {
    return this.kids.map((kid) => this.#hmacIdentifierWith(value, kid));
  }

  /** `<id>.<kid>.<mac>`, signed under the active key. `id` is a 16 to 64 character base64url id. */
  signCookieValue(id: string): string {
    if (typeof id !== 'string' || !COOKIE_ID_PATTERN.test(id)) {
      throw new UbKeyringError('INVALID_INPUT');
    }
    return `${id}.${this.activeKid}.${this.#cookieMac(id, this.activeKid)}`;
  }

  /** Checks a `dt_did` value in constant time. Never throws for bad input. */
  verifyCookieValue(cookie: unknown): UbCookieVerification {
    if (typeof cookie !== 'string' || cookie.length > 256) {
      return { ok: false, reason: 'malformed' };
    }
    const parts = cookie.split('.');
    if (parts.length !== 3) {
      return { ok: false, reason: 'malformed' };
    }
    const [id, kid, mac] = parts;
    if (
      !id ||
      !kid ||
      !mac ||
      !COOKIE_ID_PATTERN.test(id) ||
      !KID_PATTERN.test(kid)
    ) {
      return { ok: false, reason: 'malformed' };
    }
    if (!this.#masters.has(kid)) {
      return { ok: false, reason: 'unknown_kid' };
    }
    const expected = Buffer.from(this.#cookieMac(id, kid), 'utf8');
    const given = Buffer.from(mac, 'utf8');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return { ok: false, reason: 'bad_mac' };
    }
    return { ok: true, id, kid };
  }

  /** Safe for logs and JSON: ids only, never key material. */
  toJSON(): { activeKid: string; kids: readonly string[] } {
    return { activeKid: this.activeKid, kids: this.kids };
  }

  #hmacIdentifierWith(value: string, kid: string): UbHashed {
    if (typeof value !== 'string') {
      throw new UbKeyringError('INVALID_INPUT');
    }
    const hash = createHmac('sha256', this.derive('id', kid))
      .update(value, 'utf8')
      .digest('hex');
    return { kid, hash };
  }

  #cookieMac(id: string, kid: string): string {
    return createHmac('sha256', this.derive('cookie', kid))
      .update(`${id}.${kid}`, 'utf8')
      .digest('base64url');
  }
}

/**
 * Reads and validates `UB_KEYRING` from the environment object the caller passes in.
 * Throws `UbKeyringError` (fixed message) for a missing, malformed or short key.
 */
export function parseKeyring(
  env: Readonly<Record<string, string | undefined>>
): UbKeyring {
  const raw = env[UB_KEYRING_ENV];
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new UbKeyringError('MISSING');
  }

  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    // The parser's own message quotes the input, so it is dropped.
    throw new UbKeyringError('MALFORMED');
  }

  if (
    !isPlainObject(doc) ||
    typeof doc['active'] !== 'string' ||
    !isPlainObject(doc['keys'])
  ) {
    throw new UbKeyringError('MALFORMED');
  }

  const active = doc['active'];
  const entries = Object.entries(doc['keys']);
  if (
    entries.length === 0 ||
    entries.length > MAX_KEYS ||
    !KID_PATTERN.test(active)
  ) {
    throw new UbKeyringError('MALFORMED');
  }

  const masters = new Map<string, Buffer>();
  for (const [kid, value] of entries) {
    if (!KID_PATTERN.test(kid)) {
      throw new UbKeyringError('MALFORMED');
    }
    masters.set(kid, decodeMasterKey(value));
  }

  if (!masters.has(active)) {
    throw new UbKeyringError('MALFORMED');
  }

  return new UbKeyring(active, masters);
}
