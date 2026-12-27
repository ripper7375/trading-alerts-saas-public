/**
 * Test 3: Alerts API Load
 *
 * Tests the core Alerts API under sustained load, as one signed-in test user:
 * mostly listing alerts, some filtered lists, and some create requests that the
 * app must refuse.
 *
 * It creates no alerts. The create requests are invalid on purpose (symbol,
 * timeframe and price), so they pass through sign-in, plan and input checks and
 * write nothing. If one is accepted, the test aborts.
 *
 * Target: p95 < 500ms, 50 concurrent users, <1% errors
 *
 * Prerequisites:
 *   A test user (see "Test user" in k6-tests/README.md)
 *
 * @example Run locally:
 *   k6 run k6-tests/03-alerts-api-load.js
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';
import { jsonOf, signInOrStop, useSession } from './auth.js';
import { BASE_URL, THRESHOLDS, HEADERS, logConfig } from './config.js';

// Custom metrics
const getAlertsDuration = new Trend('get_alerts_duration');
const refusedAlertDuration = new Trend('refused_alert_duration');

export const options = {
  // Staged load test
  stages: [
    { duration: '1m', target: 30 }, // Ramp up to 30 users
    { duration: '2m', target: 50 }, // Stay at 50 users
    { duration: '30s', target: 0 }, // Ramp down
  ],

  // A wrong answer must fail the run, not only be logged.
  thresholds: {
    ...THRESHOLDS.standard,
    'checks{contract:list}': ['rate>0.99'],
    'checks{contract:filtered}': ['rate>0.99'],
    'checks{contract:refusal}': ['rate>0.99'],
    get_alerts_duration: ['p(95)<500'],
    refused_alert_duration: ['p(95)<800'],
  },

  // Tags
  tags: {
    testName: 'alerts-api-load',
    testType: 'api',
  },
};

/**
 * Setup - sign in; every VU shares this session
 */
export function setup() {
  logConfig();

  const { cookies, user } = signInOrStop();

  console.log(`Signed in (${user.tier}), starting alerts API load test...`);
  return { startTime: new Date().toISOString(), cookies, tier: user.tier };
}

/** The alerts of a list response, or null when the response is not a list. */
function alertsOf(res) {
  const body = jsonOf(res);
  return res.status === 200 && body && Array.isArray(body.alerts)
    ? body.alerts
    : null;
}

/**
 * How the app refuses the invalid alert: 400 for invalid input. A FREE user is
 * stopped by the plan check first (403), except behind the operation service,
 * which validates the input before the plan.
 */
function isRefusal(res, tier) {
  const body = jsonOf(res) || {};
  if (res.status === 400) return body.error === 'Invalid input';
  return tier === 'FREE' && res.status === 403 && body.code === 'PRO_FEATURE';
}

export default function (data) {
  useSession(data.cookies);

  // Group: GET Alerts (every iteration)
  group('GET Alerts', function () {
    const res = http.get(`${BASE_URL}/api/alerts`, {
      headers: HEADERS.json,
      tags: { name: 'GET /api/alerts' },
    });
    getAlertsDuration.add(res.timings.duration);

    check(
      res,
      { 'GET alerts returns a list': (r) => alertsOf(r) !== null },
      { contract: 'list' }
    );
  });

  sleep(2);

  // Group: POST an invalid alert (about 10% of iterations)
  if (Math.random() < 0.1) {
    group('POST Alert (refused)', function () {
      const res = http.post(
        `${BASE_URL}/api/alerts`,
        JSON.stringify({
          symbol: 'EURUSD',
          timeframe: 'H1',
          conditionType: 'price_above',
          targetValue: -1,
          name: 'k6 load test (must be refused)',
        }),
        {
          headers: HEADERS.json,
          tags: { name: 'POST /api/alerts' },
          responseCallback: http.expectedStatuses(400, 403),
        }
      );

      if (res.status === 201 || (jsonOf(res) || {}).alert) {
        exec.test.abort(
          'The app accepted an invalid alert and may have stored it'
        );
      }
      refusedAlertDuration.add(res.timings.duration);

      check(
        res,
        { 'invalid alert is refused': (r) => isRefusal(r, data.tier) },
        { contract: 'refusal' }
      );
    });
  }

  // Group: GET active alerts (about 10% of iterations)
  if (Math.random() < 0.1) {
    group('GET Alerts (filtered)', function () {
      const res = http.get(`${BASE_URL}/api/alerts?status=active`, {
        headers: HEADERS.json,
        tags: { name: 'GET /api/alerts?status=active' },
      });

      check(
        res,
        {
          'filtered list holds only active alerts': (r) => {
            const alerts = alertsOf(r);
            return alerts !== null && alerts.every((a) => a.isActive === true);
          },
        },
        { contract: 'filtered' }
      );
    });
  }

  sleep(3);
}

/**
 * Teardown
 */
export function teardown(data) {
  console.log(`
=====================================
Alerts API Load Test Complete
=====================================
Started: ${data.startTime}
Ended: ${new Date().toISOString()}
=====================================
  `);
}
