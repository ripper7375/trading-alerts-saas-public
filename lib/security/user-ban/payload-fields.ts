/**
 * Which values of a request may be looked at, and under what name. A credential, one-time code,
 * card, bank, payout or tax field, or any field of an identity form, is never looked at, and
 * neither is anything inside it. The public privacy policy says so: keep the two in step.
 *
 * @module lib/security/user-ban/payload-fields
 */

export interface RequestField {
  field: string;
  value: string;
}

const MAX_BODY_FIELDS = 1_000;
const MAX_QUERY_FIELDS = 100;
const MAX_NAME_CHARS = 128;
const MAX_ROUTE_CHARS = 512;

/** Part of a field's name (lower case, letters and digits only) that closes it. */
const SENSITIVE_PARTS = [
  'password',
  'passwd',
  'passphrase',
  'passcode',
  'secret',
  'token',
  'jwt',
  'authorization',
  'cookie',
  'credential',
  'signature',
  'apikey',
  'privatekey',
  'recovery',
  'otp',
  'totp',
  'twofactor',
  'cvv',
  'cvc',
  'card',
  'iban',
  'swift',
  'routing',
  'account',
  'bank',
  'payout',
  'payment',
  'promptpay',
  'wallet',
  'beneficiary',
  'tax',
  'kyc',
  'ssn',
  'passport',
  'nationalid',
  'idnumber',
  'documentnumber',
  'legalname',
  'residentialaddress',
  'dateofbirth',
  'birthdate',
];
const SENSITIVE_NAMES = new Set([
  'pin',
  'pwd',
  'mfa',
  'vat',
  'tin',
  'dob',
  'sig',
  'sid',
]);

export function isSensitiveField(name: string): boolean {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    SENSITIVE_NAMES.has(key) ||
    key.endsWith('code') ||
    key.endsWith('codes') ||
    SENSITIVE_PARTS.some((part) => key.includes(part))
  );
}

const named = (parent: string, name: string): string =>
  parent.length < MAX_NAME_CHARS ? `${parent}${name}` : parent;

/** The text values of a parsed JSON body, in the order they appear. */
export function bodyFields(body: unknown): RequestField[] {
  const fields: RequestField[] = [];
  // A stack, not recursion: the nesting is the client's choice.
  const pending: Array<[value: unknown, field: string]> = [[body, 'body']];
  while (pending.length > 0 && fields.length < MAX_BODY_FIELDS) {
    const [value, field] = pending.pop()!;
    if (typeof value === 'string') {
      if (value) fields.push({ field, value });
      continue;
    }
    if (!value || typeof value !== 'object') continue;
    const inside: Array<[unknown, string]> = Array.isArray(value)
      ? value.map((item, i) => [item, named(field, `[${i}]`)])
      : Object.entries(value)
          .filter(([name]) => !isSensitiveField(name))
          .map(([name, item]) => [item, named(field, `.${name}`)]);
    for (let i = inside.length - 1; i >= 0; i -= 1) pending.push(inside[i]!);
  }
  return fields;
}

/** The query parameters. A parameter without a value is its name. */
export function queryFields(params: URLSearchParams): RequestField[] {
  return [...params]
    .slice(0, MAX_QUERY_FIELDS)
    .filter(([name]) => !isSensitiveField(name))
    .map(([name, value]) =>
      value
        ? { field: `query.${name}`, value }
        : { field: 'query', value: name }
    )
    .filter(({ value }) => value !== '');
}

/** Account fields that only the server sets. */
const SERVER_SET_FIELDS = [
  'isAdmin',
  'role',
  'sessionVersion',
  'emailVerified',
  'accountStatus',
  'isAffiliate',
  'isReseller',
];

/** The first of them a parsed body carries, as a field name. The value is not read. */
export function serverSetField(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const name = SERVER_SET_FIELDS.find((field) =>
    Object.prototype.hasOwnProperty.call(body, field)
  );
  return name ? `body.${name}` : null;
}

/** A fixed part of a route: lower-case words, never an id. */
const ROUTE_WORD = /^(?:[a-z]{1,30}(?:-[a-z]{1,30}){0,5}\d?|2fa)$/;

/** The path with every part that could be an id, a token or a payload replaced. */
export function routeTemplateOf(path: string): string {
  return path
    .split('/')
    .map((part) => (part === '' || ROUTE_WORD.test(part) ? part : '[param]'))
    .join('/')
    .slice(0, MAX_ROUTE_CHARS);
}
