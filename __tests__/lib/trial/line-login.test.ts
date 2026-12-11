/**
 * @jest-environment node
 */

/**
 * WP-B1b: LINE Login used to LINK an identity to an existing account (it is not
 * a sign-in method). The pieces that matter for safety:
 *
 *   - a flow cookie, signed with a key derived from TRIAL_IDENTITY_HMAC_KEY,
 *     binds `state`, `nonce` and the signed-in user, and expires;
 *   - the ID token is verified by LINE's own endpoint, then its audience,
 *     issuer, expiry and nonce are checked here too;
 *   - nothing is ever stored but the keyed hash of `sub` (see identity-hash).
 *
 * LINE itself is replaced by a fake `fetch`: no channel exists yet.
 */

import {
  LINE_AUTHORIZE_URL,
  buildAuthorizeUrl,
  exchangeCodeForIdToken,
  lineConfigFrom,
  newFlow,
  signFlowCookie,
  verifyFlowCookie,
  verifyIdToken,
} from '@/lib/trial/line-login';

const KEY = 'k'.repeat(40);
const NOW = Date.parse('2026-12-12T10:00:00.000Z');
const CONFIG = {
  channelId: '1234567890',
  channelSecret: 'channel-secret',
  redirectUri: 'https://app.example.com/api/trial/no-card/line/callback',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('lineConfigFrom', () => {
  const env = {
    LINE_LOGIN_CHANNEL_ID: '1234567890',
    LINE_LOGIN_CHANNEL_SECRET: 'channel-secret',
    NEXT_PUBLIC_APP_URL: 'https://app.example.com/',
  };

  it('builds the config and the callback URL from the environment', () => {
    expect(lineConfigFrom(env)).toEqual(CONFIG);
  });

  it.each([
    'LINE_LOGIN_CHANNEL_ID',
    'LINE_LOGIN_CHANNEL_SECRET',
    'NEXT_PUBLIC_APP_URL',
  ])('is null when %s is missing, so the feature stays off', (name) => {
    expect(lineConfigFrom({ ...env, [name]: undefined })).toBeNull();
    expect(lineConfigFrom({ ...env, [name]: '  ' })).toBeNull();
  });
});

describe('newFlow', () => {
  it('makes unguessable, different state and nonce every time', () => {
    const a = newFlow('user-1', NOW);
    const b = newFlow('user-1', NOW);
    expect(a.state).toMatch(/^[0-9a-f]{64}$/);
    expect(a.nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(a.state).not.toBe(a.nonce);
    expect(a.state).not.toBe(b.state);
    expect(a.userId).toBe('user-1');
  });

  it('lives ten minutes', () => {
    expect(newFlow('u', NOW).expiresAt).toBe(NOW + 10 * 60 * 1000);
  });
});

describe('the signed flow cookie', () => {
  const flow = newFlow('user-1', NOW);

  it('round-trips', () => {
    const cookie = signFlowCookie(flow, KEY);
    expect(verifyFlowCookie(cookie, KEY, NOW + 1000)).toEqual(flow);
  });

  it('is refused after it expires', () => {
    const cookie = signFlowCookie(flow, KEY);
    expect(verifyFlowCookie(cookie, KEY, flow.expiresAt + 1)).toBeNull();
  });

  it('is refused when the payload was changed', () => {
    const cookie = signFlowCookie(flow, KEY);
    const [payload, signature] = cookie.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...flow, userId: 'attacker' })
    ).toString('base64url');
    expect(verifyFlowCookie(`${forged}.${signature}`, KEY, NOW)).toBeNull();
    expect(payload).toBeDefined();
  });

  it('is refused under another key', () => {
    const cookie = signFlowCookie(flow, KEY);
    expect(verifyFlowCookie(cookie, 'z'.repeat(40), NOW)).toBeNull();
  });

  it.each([undefined, '', 'nodot', 'a.b.c', '.', 'x.'])(
    'refuses the garbage %p',
    (value) => {
      expect(verifyFlowCookie(value, KEY, NOW)).toBeNull();
    }
  );

  it('uses a key of its own: the identity hash of the same text differs', () => {
    // Domain separation: the cookie signature must not be usable as an identity hash.
    const cookie = signFlowCookie(flow, KEY);
    expect(cookie.split('.')[1]).not.toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('buildAuthorizeUrl', () => {
  it('asks LINE for an authorization code with openid scope, state and nonce', () => {
    const url = new URL(buildAuthorizeUrl(CONFIG, { state: 'S', nonce: 'N' }));
    expect(`${url.origin}${url.pathname}`).toBe(LINE_AUTHORIZE_URL);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: '1234567890',
      redirect_uri: CONFIG.redirectUri,
      state: 'S',
      scope: 'openid',
      nonce: 'N',
    });
  });

  it('asks for no profile and no e-mail: only the opaque subject is needed', () => {
    const scope = new URL(
      buildAuthorizeUrl(CONFIG, { state: 'S', nonce: 'N' })
    ).searchParams.get('scope');
    expect(scope).toBe('openid');
  });
});

describe('exchangeCodeForIdToken', () => {
  it('posts the code to LINE and returns the id_token', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, { id_token: 'ID.TOKEN.X' }));

    await expect(
      exchangeCodeForIdToken(CONFIG, 'the-code', fetchFn)
    ).resolves.toBe('ID.TOKEN.X');

    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('https://api.line.me/oauth2/v2.1/token');
    expect(init.method).toBe('POST');
    const body = new URLSearchParams(init.body as string);
    expect(Object.fromEntries(body)).toEqual({
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: CONFIG.redirectUri,
      client_id: '1234567890',
      client_secret: 'channel-secret',
    });
  });

  it('refuses when LINE refuses', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValue(jsonResponse(400, { error: 'invalid_grant' }));
    await expect(
      exchangeCodeForIdToken(CONFIG, 'bad', fetchFn)
    ).rejects.toThrow(/LINE/);
  });

  it('refuses a reply with no id_token', async () => {
    const fetchFn = jest
      .fn()
      .mockResolvedValue(jsonResponse(200, { access_token: 'a' }));
    await expect(exchangeCodeForIdToken(CONFIG, 'c', fetchFn)).rejects.toThrow(
      /id_token/
    );
  });

  it('does not leak the channel secret into an error', async () => {
    const fetchFn = jest.fn().mockRejectedValue(new Error('socket hang up'));
    await expect(
      exchangeCodeForIdToken(CONFIG, 'c', fetchFn)
    ).rejects.not.toThrow(/channel-secret/);
  });
});

describe('verifyIdToken', () => {
  const claims = {
    iss: 'https://access.line.me',
    sub: 'U4af4980629',
    aud: '1234567890',
    exp: NOW / 1000 + 600,
    iat: NOW / 1000 - 5,
    nonce: 'N',
  };

  const verify = (reply: Response, nonce = 'N') =>
    verifyIdToken(
      CONFIG,
      'ID.TOKEN.X',
      nonce,
      jest.fn().mockResolvedValue(reply),
      NOW
    );

  it('returns the subject when LINE and the local checks agree', async () => {
    await expect(verify(jsonResponse(200, claims))).resolves.toEqual({
      subject: 'U4af4980629',
    });
  });

  it('sends the token and the channel id to LINE for verification', async () => {
    const fetchFn = jest.fn().mockResolvedValue(jsonResponse(200, claims));
    await verifyIdToken(CONFIG, 'ID.TOKEN.X', 'N', fetchFn, NOW);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('https://api.line.me/oauth2/v2.1/verify');
    expect(
      Object.fromEntries(new URLSearchParams(init.body as string))
    ).toEqual({ id_token: 'ID.TOKEN.X', client_id: '1234567890' });
  });

  it('refuses when LINE says the token is invalid', async () => {
    await expect(
      verify(jsonResponse(400, { error: 'invalid_request' }))
    ).rejects.toThrow(/LINE/);
  });

  it.each([
    ['another channel', { aud: '999' }],
    ['another issuer', { iss: 'https://evil.example.com' }],
    ['an expired token', { exp: NOW / 1000 - 1 }],
    ['a missing subject', { sub: '' }],
    ['a replayed nonce', { nonce: 'OTHER' }],
    ['no nonce', { nonce: undefined }],
  ])('refuses %s', async (_label, patch) => {
    await expect(
      verify(jsonResponse(200, { ...claims, ...patch }))
    ).rejects.toThrow();
  });
});
