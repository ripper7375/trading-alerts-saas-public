/**
 * LINE Login used to LINK an identity to an existing DavinTrade account
 * (WP-B1b). It is not a sign-in method: the visitor is already signed in, and
 * LINE only proves they control one LINE account, once.
 *
 * What keeps it safe:
 *
 * - A flow cookie, HMAC-signed under a key derived from
 *   `TRIAL_IDENTITY_HMAC_KEY` (domain-separated, so a cookie signature can never
 *   be mistaken for an identity hash), binds `state`, `nonce` and the signed-in
 *   user, and expires after ten minutes.
 * - The ID token is verified by LINE's own endpoint, then its audience, issuer,
 *   expiry, subject and nonce are checked here as well.
 * - Only `openid` scope is requested: no profile, no e-mail, no name. The
 *   opaque subject is the only thing read, and only its keyed hash is stored.
 * - Errors never carry the channel secret.
 *
 * Server only. `fetch` is injectable; tests use a fake LINE.
 *
 * @module lib/trial/line-login
 */

import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export const LINE_AUTHORIZE_URL =
  'https://access.line.me/oauth2/v2.1/authorize';
const LINE_TOKEN_URL = 'https://api.line.me/oauth2/v2.1/token';
const LINE_VERIFY_URL = 'https://api.line.me/oauth2/v2.1/verify';
const LINE_ISSUER = 'https://access.line.me';

/** The callback path, under the app's own origin. */
export const LINE_CALLBACK_PATH = '/api/trial/no-card/line/callback';

/** The flow cookie: its name and the one path it is sent to. */
export const FLOW_COOKIE = 'trial_line_flow';
export const FLOW_COOKIE_PATH = '/api/trial/no-card/line';

/** How long a visitor has to finish at LINE. */
const FLOW_LIFETIME_MS = 10 * 60 * 1000;

export interface LineConfig {
  channelId: string;
  channelSecret: string;
  redirectUri: string;
}

export interface LineFlow {
  state: string;
  nonce: string;
  userId: string;
  expiresAt: number;
}

type FetchFn = (
  input: string,
  init: { method: string; headers: Record<string, string>; body: string }
) => Promise<Response>;

function present(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * The LINE channel and the callback URL from the environment, or null when any
 * piece is missing (the feature then stays off).
 */
export function lineConfigFrom(
  env: Record<string, string | undefined> = process.env
): LineConfig | null {
  const channelId = env['LINE_LOGIN_CHANNEL_ID'];
  const channelSecret = env['LINE_LOGIN_CHANNEL_SECRET'];
  const appUrl = env['NEXT_PUBLIC_APP_URL'];
  if (!present(channelId) || !present(channelSecret) || !present(appUrl)) {
    return null;
  }
  return {
    channelId: channelId.trim(),
    channelSecret: channelSecret.trim(),
    redirectUri: `${appUrl.trim().replace(/\/+$/, '')}${LINE_CALLBACK_PATH}`,
  };
}

/** A fresh flow for a signed-in user: new `state` and `nonce`, ten minutes. */
export function newFlow(userId: string, now: number = Date.now()): LineFlow {
  return {
    state: randomBytes(32).toString('hex'),
    nonce: randomBytes(32).toString('hex'),
    userId,
    expiresAt: now + FLOW_LIFETIME_MS,
  };
}

function cookieKey(key: string): Buffer {
  return createHmac('sha256', key).update('trial-line-flow-v1').digest();
}

function sign(payload: string, key: string): string {
  return createHmac('sha256', cookieKey(key))
    .update(payload)
    .digest('base64url');
}

/** `payload.signature`, both base64url. */
export function signFlowCookie(flow: LineFlow, key: string): string {
  const payload = Buffer.from(JSON.stringify(flow)).toString('base64url');
  return `${payload}.${sign(payload, key)}`;
}

/** The flow in a cookie value, or null when it is missing, forged or expired. */
export function verifyFlowCookie(
  value: string | undefined,
  key: string,
  now: number = Date.now()
): LineFlow | null {
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payload, signature] = parts as [string, string];

  const expected = Buffer.from(sign(payload, key));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }

  let flow: unknown;
  try {
    flow = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const candidate = flow as Partial<LineFlow> | null;
  if (
    !candidate ||
    typeof candidate.state !== 'string' ||
    typeof candidate.nonce !== 'string' ||
    typeof candidate.userId !== 'string' ||
    typeof candidate.expiresAt !== 'number'
  ) {
    return null;
  }
  if (now > candidate.expiresAt) return null;
  return candidate as LineFlow;
}

/** Where to send the visitor to log in at LINE. `openid` scope only. */
export function buildAuthorizeUrl(
  config: LineConfig,
  flow: { state: string; nonce: string }
): string {
  const url = new URL(LINE_AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.channelId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('state', flow.state);
  url.searchParams.set('scope', 'openid');
  url.searchParams.set('nonce', flow.nonce);
  return url.toString();
}

const defaultFetch: FetchFn = (input, init) => fetch(input, init);

function form(values: Record<string, string>): string {
  return new URLSearchParams(values).toString();
}

const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };

/** Trade the authorization code for an ID token. */
export async function exchangeCodeForIdToken(
  config: LineConfig,
  code: string,
  fetchFn: FetchFn = defaultFetch
): Promise<string> {
  let response: Response;
  try {
    response = await fetchFn(LINE_TOKEN_URL, {
      method: 'POST',
      headers: FORM_HEADERS,
      body: form({
        grant_type: 'authorization_code',
        code,
        redirect_uri: config.redirectUri,
        client_id: config.channelId,
        client_secret: config.channelSecret,
      }),
    });
  } catch {
    throw new Error('LINE token request failed');
  }
  if (!response.ok) {
    throw new Error(`LINE refused the authorization code (${response.status})`);
  }
  const body = (await response.json().catch(() => null)) as {
    id_token?: unknown;
  } | null;
  if (!body || typeof body.id_token !== 'string' || body.id_token === '') {
    throw new Error('LINE answered without an id_token');
  }
  return body.id_token;
}

/**
 * Verify an ID token with LINE, then check what LINE returned: audience (this
 * channel), issuer, expiry, a subject, and the nonce of THIS flow.
 */
export async function verifyIdToken(
  config: LineConfig,
  idToken: string,
  expectedNonce: string,
  fetchFn: FetchFn = defaultFetch,
  now: number = Date.now()
): Promise<{ subject: string }> {
  let response: Response;
  try {
    response = await fetchFn(LINE_VERIFY_URL, {
      method: 'POST',
      headers: FORM_HEADERS,
      body: form({ id_token: idToken, client_id: config.channelId }),
    });
  } catch {
    throw new Error('LINE verify request failed');
  }
  if (!response.ok) {
    throw new Error(`LINE refused the ID token (${response.status})`);
  }
  const claims = (await response.json().catch(() => null)) as {
    iss?: unknown;
    sub?: unknown;
    aud?: unknown;
    exp?: unknown;
    nonce?: unknown;
  } | null;
  if (!claims) throw new Error('LINE verify answered with no claims');
  if (claims.aud !== config.channelId) {
    throw new Error('ID token audience is not this channel');
  }
  if (claims.iss !== LINE_ISSUER) {
    throw new Error('ID token issuer is not LINE');
  }
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) {
    throw new Error('ID token has expired');
  }
  if (typeof claims.sub !== 'string' || claims.sub.trim() === '') {
    throw new Error('ID token has no subject');
  }
  if (typeof claims.nonce !== 'string' || claims.nonce !== expectedNonce) {
    throw new Error('ID token nonce does not match this flow');
  }
  return { subject: claims.sub };
}
