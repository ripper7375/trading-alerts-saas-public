/**
 * Scripted NextAuth credentials sign-in, shared by tests 02, 03 and 04.
 *
 * NextAuth answers 200 to a sign-in it rejected for a bad CSRF token, so the status
 * alone does not say that anyone is signed in. The proof used here is the session
 * itself: a session cookie, and /api/auth/session naming the test user.
 *
 * Every successful sign-in writes to the target (a device session, a login history
 * row) and, past two devices, e-mails the account. Keep sign-ins few.
 */

import http from 'k6/http';
import { fail } from 'k6';
import { BASE_URL, TEST_USER } from './config.js';

// The `__Secure-` name is used over HTTPS; a long token is split into `.0`, `.1`, ...
const SESSION_COOKIE = /^(__Secure-)?next-auth\.session-token(\.\d+)?$/;

/** The JSON body of a response, or null when it is not JSON. */
export function jsonOf(res) {
  try {
    return JSON.parse(res.body) || null;
  } catch {
    return null;
  }
}

/** Puts the session cookies in this VU's jar. k6 empties the jar every iteration. */
export function useSession(cookies) {
  const jar = http.cookieJar();
  Object.keys(cookies).forEach((name) => {
    jar.set(BASE_URL, name, cookies[name]);
  });
}

export function readSession() {
  return http.get(`${BASE_URL}/api/auth/session`, {
    tags: { name: 'GET /api/auth/session' },
  });
}

/** True only for a session response that names the test user. */
export function namesTestUser(res) {
  const body = jsonOf(res);
  const user = body && body.user;
  return (
    res.status === 200 &&
    !!user &&
    !!user.id &&
    String(user.email).toLowerCase() === TEST_USER.email.trim().toLowerCase()
  );
}

/** Why NextAuth refused the sign-in, or null. */
function refusalReason(res) {
  const target = String((jsonOf(res) || {}).url || '');
  if (target.includes('csrf=true')) return 'the CSRF token was rejected';

  const error = target.match(/[?&]error=([^&]*)/);
  // The two-factor code carries a signed challenge after ':'; keep it out of the logs.
  if (error) return decodeURIComponent(error[1]).split(':')[0];

  return res.status === 200 ? null : `status ${res.status}`;
}

/**
 * Signs in once and proves the session.
 *
 * @returns {{cookies?: Object, user?: Object, error?: string, response?: Object}}
 *   `error` says why there is no session; `response` is the sign-in request.
 */
export function signIn() {
  const csrfRes = http.get(`${BASE_URL}/api/auth/csrf`, {
    tags: { name: 'GET /api/auth/csrf' },
  });
  const csrfToken = (jsonOf(csrfRes) || {}).csrfToken;
  if (!csrfToken) {
    return { error: `no CSRF token (status ${csrfRes.status})` };
  }

  const response = http.post(
    `${BASE_URL}/api/auth/callback/credentials`,
    {
      email: TEST_USER.email,
      password: TEST_USER.password,
      csrfToken: csrfToken,
      callbackUrl: `${BASE_URL}/dashboard`,
      json: 'true',
    },
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      tags: { name: 'POST /api/auth/callback/credentials' },
      redirects: 0,
    }
  );

  const refused = refusalReason(response);
  if (refused) return { error: refused, response };

  const cookies = {};
  Object.keys(response.cookies).forEach((name) => {
    if (SESSION_COOKIE.test(name)) {
      cookies[name] = response.cookies[name][0].value;
    }
  });
  if (Object.keys(cookies).length === 0) {
    return { error: 'no session cookie was set', response };
  }

  useSession(cookies);
  const sessionRes = readSession();
  if (!namesTestUser(sessionRes)) {
    return {
      error: `the cookie gave no session for the test user (status ${sessionRes.status})`,
      response,
    };
  }

  return { cookies, user: jsonOf(sessionRes).user, response };
}

/** For setup(): a test that needs a session stops here when there is none. */
export function signInOrStop() {
  const result = signIn();
  if (result.error) {
    fail(
      `Sign-in failed: ${result.error}. See "Test user" in k6-tests/README.md.`
    );
  }
  return result;
}
