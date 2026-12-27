/**
 * Test 2: Authentication Load
 *
 * Two parts, one after the other:
 *  1. Up to 50 users read the session of one signed-in test user. This is the
 *     authentication check every signed-in page and API call makes.
 *  2. A few full sign-ins, one at a time.
 *
 * Sign-ins are few and never parallel on purpose. The app counts an attempt
 * against the account before it checks the password (5 per 15 minutes, handed
 * back on success), so parallel sign-ins of one account are refused. Each sign-in
 * also records a device and can e-mail the account. See k6-tests/auth.js.
 *
 * Target: session reads p95 < 500ms, sign-in p95 < 1500ms, every sign-in succeeds
 *
 * @example Run locally:
 *   k6 run k6-tests/02-auth-load.js
 *
 * @example Run with custom credentials and more sign-ins:
 *   TEST_EMAIL=user@test.com TEST_PASSWORD=<PASSWORD> LOGIN_ITERATIONS=10 \
 *     k6 run k6-tests/02-auth-load.js
 */

import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import {
  namesTestUser,
  readSession,
  signIn,
  signInOrStop,
  useSession,
} from './auth.js';
import { THRESHOLDS, logConfig } from './config.js';

const LOGIN_ITERATIONS = Number(__ENV.LOGIN_ITERATIONS || 5);

// Custom metrics
const loginSuccess = new Counter('login_success');
const loginDuration = new Trend('login_duration');

export const options = {
  scenarios: {
    session_reads: {
      executor: 'ramping-vus',
      exec: 'readSessions',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 20 }, // Ramp up to 20 users
        { duration: '1m', target: 50 }, // Stay at 50 users
        { duration: '30s', target: 0 }, // Ramp down
      ],
      gracefulStop: '5s',
      gracefulRampDown: '5s',
    },
    sign_ins: {
      executor: 'per-vu-iterations',
      exec: 'signInAgain',
      vus: 1,
      iterations: LOGIN_ITERATIONS,
      // After the session reads: a sign-in can end the session they use
      startTime: '2m10s',
      maxDuration: '2m',
    },
  },

  // A wrong answer must fail the run, not only be logged.
  thresholds: {
    ...THRESHOLDS.standard,
    'checks{contract:session}': ['rate>0.99'],
    'checks{contract:sign_in}': ['rate==1'],
    // A rate with no samples passes, so also require the sign-ins to have happened
    login_success: [`count>=${LOGIN_ITERATIONS}`],
    login_duration: ['p(95)<1500'],
  },

  // Tags
  tags: {
    testName: 'auth-load',
    testType: 'authentication',
  },
};

/**
 * Setup - sign in once; the session reads share this session
 */
export function setup() {
  logConfig();

  const { cookies } = signInOrStop();

  console.log('Signed in, starting load test...');
  return { startTime: new Date().toISOString(), cookies };
}

export function readSessions(data) {
  useSession(data.cookies);

  check(
    readSession(),
    { 'session names the test user': namesTestUser },
    { contract: 'session' }
  );

  // Wait between page loads (simulates real user behavior)
  sleep(Math.random() * 2 + 1); // 1-3 seconds
}

export function signInAgain() {
  const result = signIn();

  if (result.response) {
    loginDuration.add(result.response.timings.duration);
  }

  const signedIn = check(
    result,
    { 'signed in with a session for the test user': (r) => !r.error },
    { contract: 'sign_in' }
  );

  if (signedIn) {
    loginSuccess.add(1);
  } else {
    console.log(`Sign-in failed: ${result.error}`);
  }

  sleep(2);
}

/**
 * Teardown
 */
export function teardown(data) {
  console.log(`
=====================================
Auth Load Test Complete
=====================================
Started: ${data.startTime}
Ended: ${new Date().toISOString()}
=====================================
  `);
}
