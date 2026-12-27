/**
 * Test 4: Checkout Load
 *
 * Tests POST /api/checkout under load, as one signed-in test user, up to the
 * point where Stripe would be called.
 *
 * It creates no Stripe checkout session. Each request asks for a private offer
 * that does not exist, so the app signs the user in, reads the plan and the trial
 * from the database and refuses. If a session is created anyway, the test aborts.
 * Stripe itself is therefore NOT load-tested here.
 *
 * Expected refusal: OFFER_NOT_AVAILABLE for a FREE user (and a PRO trial),
 * ALREADY_PRO for a PRO user.
 *
 * Target: p95 < 500ms, 10 concurrent users, <1% errors
 *
 * @example Run locally:
 *   k6 run k6-tests/04-checkout-load.js
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';
import { jsonOf, signInOrStop, useSession } from './auth.js';
import { BASE_URL, THRESHOLDS, HEADERS, logConfig } from './config.js';

const NO_SUCH_OFFER = 'k6-load-test-no-such-offer';

// Custom metrics
const checkoutDuration = new Trend('checkout_duration');

export const options = {
  stages: [
    { duration: '30s', target: 5 }, // Ramp up to 5 users
    { duration: '1m', target: 10 }, // Stay at 10 users
    { duration: '30s', target: 0 }, // Ramp down
  ],

  // A wrong answer must fail the run, not only be logged.
  thresholds: {
    ...THRESHOLDS.standard,
    'checks{contract:refusal}': ['rate>0.99'],
    checkout_duration: ['p(95)<800'],
  },

  // Tags
  tags: {
    testName: 'checkout-load',
    testType: 'payment',
  },
};

/**
 * Setup - sign in; every VU shares this session
 */
export function setup() {
  logConfig();

  const { cookies, user } = signInOrStop();

  console.log(`Signed in (${user.tier}), starting checkout load test...`);
  return { startTime: new Date().toISOString(), cookies, tier: user.tier };
}

export default function (data) {
  useSession(data.cookies);

  const expectedCodes =
    data.tier === 'PRO'
      ? ['ALREADY_PRO', 'OFFER_NOT_AVAILABLE']
      : ['OFFER_NOT_AVAILABLE'];

  group('Checkout (refused)', function () {
    const res = http.post(
      `${BASE_URL}/api/checkout`,
      // No billingPeriod: a second reason to refuse where only the four-month
      // and yearly plans are sold
      JSON.stringify({ offerId: NO_SUCH_OFFER }),
      {
        headers: HEADERS.json,
        tags: { name: 'POST /api/checkout' },
        responseCallback: http.expectedStatuses(400),
        timeout: '30s',
      }
    );

    const body = jsonOf(res) || {};
    if (body.sessionId || body.url) {
      exec.test.abort(
        'The app created a checkout session. This test must create none'
      );
    }
    checkoutDuration.add(res.timings.duration);

    check(
      res,
      {
        'checkout is refused with the expected code': (r) =>
          r.status === 400 && expectedCodes.includes(body.code),
      },
      { contract: 'refusal' }
    );
  });

  // Wait between checkout attempts (users take time to decide)
  sleep(Math.random() * 3 + 5); // 5-8 seconds
}

/**
 * Teardown
 */
export function teardown(data) {
  console.log(`
=====================================
Checkout Load Test Complete
=====================================
Started: ${data.startTime}
Ended: ${new Date().toISOString()}
=====================================
  `);
}
