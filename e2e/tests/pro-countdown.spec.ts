/**
 * PRO plan countdown meter on /usage (design doc §4.12, Plan 3 Task 6).
 *
 * Opt-in: the three tests are skipped unless E2E_PRO_COUNTDOWN is set. The
 * credentials come from the environment and are never written in this file:
 *
 *   E2E_PRO_COUNTDOWN=1
 *   E2E_PRO_EMAIL=<the seeded test user's email>
 *   E2E_PRO_PASSWORD=<its password>
 *
 * Seed (DEV DATABASE ONLY, run by Davin): a PRO test user whose Subscription
 * row has billingProvider = 'RESELLER_CODE', status = 'ACTIVE',
 * expiresAt = now + 40 days, stripeSubscriptionId = NULL and
 * dLocalPaymentId = NULL, for the user with id <TEST_USER_ID>.
 *
 * Auth is the token-login bridge, exactly as drawing-line-alerts.spec.ts does.
 * The re-sync answers are stubbed in the browser (page.route), so the server
 * is never asked to change a plan.
 */
import { test, expect, type Page } from '@playwright/test';

const ENABLED = Boolean(process.env.E2E_PRO_COUNTDOWN);
const EMAIL = process.env.E2E_PRO_EMAIL ?? '';
const PASSWORD = process.env.E2E_PRO_PASSWORD ?? '';

const DAY_MS = 24 * 60 * 60 * 1000;

async function openUsage(page: Page): Promise<void> {
  const login = await page.request.post('/api/auth/token-login', {
    data: { email: EMAIL, password: PASSWORD },
  });
  expect(login.status()).toBe(200);
  await page.goto('/usage');
  await expect(page.getByRole('timer')).toBeVisible();
}

function activeSnapshot(endsAtMs: number, accessEndsAtMs: number) {
  return {
    version: 1,
    serverNow: new Date().toISOString(),
    state: 'ACTIVE',
    endsAt: new Date(endsAtMs).toISOString(),
    expiringAt: new Date(endsAtMs - 3 * DAY_MS).toISOString(),
    accessEndsAt: new Date(accessEndsAtMs).toISOString(),
  };
}

test.describe('PRO countdown on /usage', () => {
  test.skip(!ENABLED, 'Set E2E_PRO_COUNTDOWN to run the countdown e2e tests');

  test('the digits tick', async ({ page }) => {
    await openUsage(page);
    const seconds = page.getByTestId('pro-countdown-segment-second');
    const first = await seconds.innerText();
    await page.waitForTimeout(2200);
    const second = await seconds.innerText();
    expect(second).not.toBe(first);
    await expect(page.getByRole('timer')).toHaveAttribute('aria-live', 'off');
  });

  test('a later end date from the re-sync shows the added chip', async ({
    page,
  }) => {
    await openUsage(page);
    const endsAt = await page
      .locator('time[datetime]')
      .first()
      .getAttribute('datetime');
    expect(endsAt).not.toBeNull();
    const current = Date.parse(endsAt as string);

    // Stay clear of the 5 s minimum between calls, then answer the next
    // re-sync with an end date 30 days later.
    await page.waitForTimeout(5500);
    await page.route('**/api/usage/pro-countdown', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'cache-control': 'no-store' },
        body: JSON.stringify(
          activeSnapshot(
            current + 30 * DAY_MS,
            current + 30 * DAY_MS + 50 * 60_000
          )
        ),
      })
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    const chip = page.getByText('30 days added from a Reseller code');
    await expect(chip).toBeVisible({ timeout: 5000 });
    await expect(chip).toBeHidden({ timeout: 15_000 });
  });

  test('an end date in the past shows the run-out message', async ({
    page,
  }) => {
    await openUsage(page);
    await page.waitForTimeout(5500);
    await page.route('**/api/usage/pro-countdown', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'cache-control': 'no-store' },
        body: JSON.stringify(
          activeSnapshot(Date.now() - 60_000, Date.now() + 10 * 60_000)
        ),
      })
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    await expect(page.getByText('Your PRO time has run out.')).toBeVisible({
      timeout: 5000,
    });
    await expect(
      page.getByRole('link', { name: 'Activate your PRO pass' })
    ).toHaveAttribute('href', '/redeem');
  });
});
