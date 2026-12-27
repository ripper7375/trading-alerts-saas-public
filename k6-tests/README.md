# k6 Load Tests

Load and performance testing suite for Trading Alerts SaaS using [k6](https://k6.io/).

## Quick Start

### Prerequisites

1. **Install k6:**

```bash
# macOS
brew install k6

# Linux (Debian/Ubuntu)
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
  --keyserver hkp://keyserver.ubuntu.com:80 \
  --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" | \
  sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update && sudo apt-get install k6

# Windows
choco install k6

# Docker
docker pull grafana/k6
```

2. **Create a test user** on the target (tests 02 to 04; see [Test user](#test-user)).

### Run Tests

```bash
# Run individual tests
npm run test:load:health
npm run test:load:auth
npm run test:load:alerts
npm run test:load:checkout
npm run test:load:websocket
npm run test:load:spike

# Run all load tests
npm run test:load:all

# Run against staging/production
BASE_URL=https://staging.example.com npm run test:load:health
```

## Test Suite

| Test         | File                    | Description                | Target                |
| ------------ | ----------------------- | -------------------------- | --------------------- |
| Health Check | `01-health-check.js`    | Baseline connectivity test | p95 < 200ms           |
| Auth Load    | `02-auth-load.js`       | Session reads, few logins  | p95 < 500ms, 50 users |
| Alerts API   | `03-alerts-api-load.js` | Alert lists and refusals   | p95 < 500ms, 50 users |
| Checkout     | `04-checkout-load.js`   | Checkout up to Stripe      | p95 < 500ms, 10 users |
| WebSocket    | `05-websocket-load.js`  | Real-time connections      | 100 connections       |
| Spike Test   | `06-spike-test.js`      | Traffic spike simulation   | 10x traffic survival  |

## What a run changes on the target

| Test   | Writes                                                                                 |
| ------ | -------------------------------------------------------------------------------------- |
| 01, 06 | Nothing (anonymous reads)                                                              |
| 02     | 6 sign-ins by default: device sessions, login history, and e-mails to the test account |
| 03     | 1 sign-in. No alerts: its create requests are invalid on purpose and must be refused   |
| 04     | 1 sign-in. No Stripe session: it asks for an offer that does not exist                 |

Sign-ins of one account are kept few and never parallel. The app allows 5 attempts
per account in 15 minutes and gives an attempt back only when it succeeds, and it
keeps two devices signed in, so a further sign-in ends an older session and e-mails
the account. Do not use the test account elsewhere while a test runs.

`05-websocket-load.js` is not covered by this table.

## Test user

Tests 02 to 04 need an account on the target that:

- has a verified e-mail and a password, and is active;
- has two-factor authentication off;
- is preferably PRO, the tier that may create alerts (FREE also passes);
- receives mail somewhere harmless (the sign-in alerts).

The default password in `config.js` is public. Give the account your own, in
`TEST_PASSWORD` or the `LOAD_TEST_PASSWORD` secret.

The target must have `TURNSTILE_SECRET_KEY` unset. With it set, the scripted
sign-in is refused and tests 02 to 04 stop before any load.

## Configuration

Set environment variables to customize tests:

```bash
# Base URL (defaults to localhost:3000)
export BASE_URL=https://staging.example.com

# Test user credentials
export TEST_EMAIL=loadtest@example.com
export TEST_PASSWORD=LoadTest123!

# Sign-ins in test 02, after the one in its setup (default 5)
export LOGIN_ITERATIONS=5
```

Or pass inline:

```bash
BASE_URL=https://staging.example.com TEST_EMAIL=user@test.com k6 run k6-tests/02-auth-load.js
```

## Understanding Results

### What fails a run

k6 fails a run only on a crossed threshold; a failed `check()` alone changes
nothing. In tests 01 to 04 and 06 each expected answer is therefore a check
tagged `contract` or `kind:contract`, with a threshold on it, so a `200` with a
wrong body fails the run.

### Success Metrics

```
✓ status is 200
✓ response time < 500ms

checks.........................: 100.00% ✓ 2000  ✗ 0
http_req_duration..............: avg=250ms p(95)=380ms p(99)=450ms
http_req_failed................: 0.00%   ✓ 0     ✗ 2000
```

**Good indicators:**

- ✅ p95 < target threshold
- ✅ 0% failed requests
- ✅ 100% checks passed

### Warning Signs

```
✗ response time < 500ms (85% pass)
http_req_duration..............: p(95)=1200ms
http_req_failed................: 3.50%
```

**Issues to investigate:**

- ❌ p95 > 1000ms
- ❌ Error rate > 1%
- ❌ Checks failing

## CI/CD Integration

Load tests run automatically via GitHub Actions:

- **Weekly:** Smoke test runs every Sunday, only when the repository variable
  `LOAD_TEST_SCHEDULE_ENABLED` is `true`. Otherwise the run is skipped.
- **Manual:** Trigger smoke, full or spike tests via workflow_dispatch. The smoke
  job fails unless `base_url` is given or `STAGING_URL` is set.

See `.github/workflows/load-test.yml` for configuration.

### Required Secrets

| Secret               | Description             |
| -------------------- | ----------------------- |
| `STAGING_URL`        | Staging environment URL |
| `LOAD_TEST_EMAIL`    | Test user email         |
| `LOAD_TEST_PASSWORD` | Test user password      |

## Performance Baseline

Document your baseline metrics in `PERFORMANCE-BASELINE.md` after running tests.

## Troubleshooting

### `Sign-in failed: ...`

Tests 02 to 04 stop before any load and name the reason:

| Reason                        | Meaning                                              |
| ----------------------------- | ---------------------------------------------------- |
| `INVALID_CREDENTIALS`         | No such user on the target, or a wrong password      |
| `TURNSTILE_FAILED`            | The target has `TURNSTILE_SECRET_KEY` set            |
| `RATE_LIMITED`                | Too many failed attempts; wait 15 minutes            |
| `TWO_FACTOR_REQUIRED`         | Turn two-factor authentication off for the test user |
| `EMAIL_NOT_VERIFIED`          | Verify the test user's e-mail                        |
| `the CSRF token was rejected` | The CSRF cookie did not come back; check `BASE_URL`  |

### WebSocket test fails

Ensure Socket.IO server is running and accessible:

```bash
# Check if WebSocket endpoint responds
curl -I http://localhost:3000/socket.io/
```

### High error rate during tests

1. Check application logs for errors
2. Verify database connections aren't exhausted
3. Check if rate limiting is too aggressive
4. Monitor memory/CPU during tests

### Tests timeout

Increase timeout in the test file:

```javascript
const res = http.get(url, {
  timeout: '30s', // Increase from default
});
```

## Files

```
k6-tests/
├── README.md                    # This file
├── PERFORMANCE-BASELINE.md      # Template for documenting results
├── config.js                    # Shared configuration
├── auth.js                      # Shared sign-in (02 to 04)
├── 01-health-check.js           # Health check test
├── 02-auth-load.js              # Authentication load test
├── 03-alerts-api-load.js        # Alerts API load test
├── 04-checkout-load.js          # Checkout load test
├── 05-websocket-load.js         # WebSocket load test
└── 06-spike-test.js             # Spike/stress test
```

## Resources

- [k6 Documentation](https://k6.io/docs/)
- [k6 Metrics Reference](https://k6.io/docs/using-k6/metrics/)
- [k6 Thresholds](https://k6.io/docs/using-k6/thresholds/)
- [Socket.IO Testing](https://k6.io/docs/javascript-api/k6-ws/)
