/**
 * @jest-environment node
 */

/**
 * Milestone 5 (H-18): the monolith's half of the lockstep Stripe wholesale webhook, driven through
 * the shared scenario file against an in-memory database that enforces the Milestone 1 trigger
 * edges. money-service runs the SAME file in `reseller-stripe-settlement.service.spec.ts`; the
 * parity suite proves the two files and the two fake databases are identical.
 */

import fs from 'fs';
import path from 'path';

import type Stripe from 'stripe';

import {
  createWholesaleFakeDb,
  expectScenarioOutcome,
  scenarioSession,
  type WholesaleScenarioFile,
} from '../../helpers/wholesale-fake-db';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

import {
  applyStripeReversal,
  handleWholesaleCheckoutCompleted,
  type WholesaleDb,
} from '@/lib/reseller/stripe-wholesale';

const file = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'stripe-wholesale-scenarios.json'),
    'utf8'
  )
) as WholesaleScenarioFile;

describe('stripe-wholesale (monolith): shared scenarios', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it.each(file.scenarios.map((scenario) => [scenario.name, scenario] as const))(
    '%s',
    async (_name, scenario) => {
      const { db, state } = createWholesaleFakeDb(file, scenario);
      const dbLike = db as unknown as WholesaleDb;

      const result =
        scenario.event.type === 'checkout'
          ? await handleWholesaleCheckoutCompleted(
              scenarioSession(
                file,
                scenario.event.session
              ) as unknown as Stripe.Checkout.Session,
              dbLike
            )
          : await applyStripeReversal(
              scenario.event.input as unknown as Parameters<
                typeof applyStripeReversal
              >[0],
              dbLike
            );

      expectScenarioOutcome(scenario, result, state);
    }
  );

  it('a second delivery of the same paid session is a no-op after the first confirms', async () => {
    const scenario = file.scenarios[0]!;
    const { db, state } = createWholesaleFakeDb(file, scenario);
    const session = scenarioSession(
      file,
      {}
    ) as unknown as Stripe.Checkout.Session;

    expect(
      await handleWholesaleCheckoutCompleted(
        session,
        db as unknown as WholesaleDb
      )
    ).toBe('CONFIRMED');
    expect(
      await handleWholesaleCheckoutCompleted(
        session,
        db as unknown as WholesaleDb
      )
    ).toBe('DUPLICATE');
    expect(state.audit).toHaveLength(1);
  });

  it('never throws for a business mismatch (a 500 would start a Stripe retry storm)', async () => {
    for (const scenario of file.scenarios) {
      if (scenario.event.type !== 'checkout') continue;
      const { db } = createWholesaleFakeDb(file, scenario);
      await expect(
        handleWholesaleCheckoutCompleted(
          scenarioSession(
            file,
            scenario.event.session
          ) as unknown as Stripe.Checkout.Session,
          db as unknown as WholesaleDb
        )
      ).resolves.toBeDefined();
    }
  });

  it('lets a database failure propagate so the critical event answers 5xx and Stripe retries', async () => {
    const scenario = file.scenarios[0]!;
    const { db } = createWholesaleFakeDb(file, scenario);
    const broken = {
      ...db,
      resellerSettlement: {
        ...db.resellerSettlement,
        findUnique: async () => {
          throw new Error('connection lost');
        },
      },
    };
    await expect(
      handleWholesaleCheckoutCompleted(
        scenarioSession(file, {}) as unknown as Stripe.Checkout.Session,
        broken as unknown as WholesaleDb
      )
    ).rejects.toThrow('connection lost');
  });
});
