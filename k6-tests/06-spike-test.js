/**
 * Test 6: Spike Test (Burst Traffic)
 *
 * Tests how the system handles sudden traffic spikes.
 * Simulates a scenario where traffic increases 10x suddenly.
 *
 * All requests are anonymous GETs and write nothing. Each endpoint has one
 * correct answer: the public ones answer 200, the protected ones refuse with
 * 401. A 429 (a firewall or rate limit in front of the app) is accepted, but not
 * for half of the requests or more.
 *
 * Target: System doesn't crash, recovers after spike, keeps answering correctly
 *
 * @example Run locally:
 *   k6 run k6-tests/06-spike-test.js
 */

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate } from 'k6/metrics';
import { BASE_URL, THRESHOLDS, HEADERS, logConfig } from './config.js';

// Custom metrics
const successRate = new Rate('success_rate');
const rateLimited = new Rate('rate_limited');

// Mix of endpoints to test system holistically. The weights add up to 1.
const ENDPOINTS = [
  {
    name: 'health',
    path: '/api/disbursement/health',
    weight: 0.4,
    status: 200,
    body: (b) => b.status === 'healthy',
  },
  {
    name: 'capabilities',
    path: '/api/config/capabilities',
    weight: 0.2,
    status: 200,
    body: (b) =>
      b.schemaVersion === 1 &&
      !!b.tiers &&
      Array.isArray(b.tiers.symbols) &&
      b.tiers.symbols.includes('XAUUSD'),
  },
  {
    name: 'symbols',
    path: '/api/tier/symbols',
    weight: 0.2,
    status: 401,
    body: (b) => b.error === 'Unauthorized',
  },
  {
    name: 'alerts',
    path: '/api/alerts',
    weight: 0.2,
    status: 401,
    body: (b) => b.code === 'UNAUTHORIZED',
  },
];

const contractThresholds = {};
ENDPOINTS.forEach((endpoint) => {
  contractThresholds[`checks{contract:${endpoint.name}}`] = ['rate>0.95'];
});

export const options = {
  // Spike pattern: normal -> spike -> normal -> ramp down
  stages: [
    { duration: '10s', target: 10 }, // Normal load baseline
    { duration: '5s', target: 100 }, // SPIKE: Rapid increase to 100 users
    { duration: '30s', target: 100 }, // Stay at spike level
    { duration: '5s', target: 10 }, // Rapid decrease back to normal
    { duration: '20s', target: 10 }, // Recovery period at normal load
    { duration: '10s', target: 0 }, // Ramp down
  ],

  // More lenient thresholds for spike test. A wrong answer must fail the run.
  thresholds: {
    ...THRESHOLDS.spike,
    ...contractThresholds,
    success_rate: ['rate>0.80'], // Allow 20% degradation during spike
    rate_limited: ['rate<0.5'],
  },

  // Tags
  tags: {
    testName: 'spike-test',
    testType: 'stress',
  },
};

/** The answer this endpoint must give. A 429 is allowed wherever it appears. */
function request(endpoint, tags) {
  return http.get(`${BASE_URL}${endpoint.path}`, {
    headers: HEADERS.json,
    tags: { name: `GET ${endpoint.path}`, ...tags },
    responseCallback: http.expectedStatuses(endpoint.status, 429),
    timeout: '10s',
  });
}

function isCorrect(endpoint, res) {
  if (res.status !== endpoint.status) return false;
  try {
    return endpoint.body(JSON.parse(res.body));
  } catch {
    return false;
  }
}

/**
 * Setup
 */
export function setup() {
  logConfig();

  // Show how each endpoint answers before the spike
  ENDPOINTS.forEach((endpoint) => {
    const res = request(endpoint, {});
    console.log(
      `Pre-test ${endpoint.path}: ${res.status} (expected ${endpoint.status})`
    );
  });

  console.log('Starting spike test...');
  console.log(
    'WARNING: This test will generate high load. Monitor your system!'
  );

  return { startTime: new Date().toISOString() };
}

/**
 * Main test function
 */
export default function () {
  // Select endpoint based on weight
  const rand = Math.random();
  let cumWeight = 0;
  const endpoint =
    ENDPOINTS.find((ep) => {
      cumWeight += ep.weight;
      return rand <= cumWeight;
    }) || ENDPOINTS[0];

  group(`Request: ${endpoint.name}`, function () {
    const res = request(endpoint, {
      endpoint: endpoint.name,
      phase: __VU > 50 ? 'spike' : 'normal',
    });

    const limited = res.status === 429;
    rateLimited.add(limited);

    if (limited) {
      successRate.add(true);
    } else {
      successRate.add(
        check(
          res,
          { 'answers correctly': (r) => isCorrect(endpoint, r) },
          { contract: endpoint.name }
        )
      );
    }

    // Log concerning responses
    if (res.status >= 500) {
      console.log(`Server error: ${endpoint.path} returned ${res.status}`);
    }
  });

  // Shorter sleep during spike to increase load
  sleep(Math.random() * 0.5 + 0.5); // 0.5-1 second
}

/**
 * Teardown
 */
export function teardown(data) {
  console.log(`
=====================================
Spike Test Complete
=====================================
Started: ${data.startTime}
Ended: ${new Date().toISOString()}

Test Phases:
1. Normal (10s): 10 users baseline
2. Spike (35s): 100 users (10x increase)
3. Recovery (20s): Back to 10 users
4. Ramp down (10s): Graceful shutdown

Key Observations:
- Check if p95 response time stayed under 1000ms
- Check if error rate stayed under 5%
- Check if rate limiting (429) was triggered during spike
- Verify system recovered after spike
=====================================
  `);
}
