/**
 * Milestone 5 (H-18): money-service's half of the lockstep Stripe wholesale webhook, driven
 * through the shared scenario file against an in-memory database that enforces the Milestone 1
 * trigger edges. The monolith runs the SAME file (`__tests__/lib/reseller/stripe-wholesale.test.ts`);
 * its parity suite proves the two files and the two fake databases are byte-identical.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

import type Stripe from 'stripe';

import type { PrismaService } from '../prisma/prisma.service';
import {
  createWholesaleFakeDb,
  expectScenarioOutcome,
  scenarioSession,
  type WholesaleScenarioFile,
} from '../test-utils/wholesale-fake-db';

import { ResellerStripeSettlementService } from './reseller-stripe-settlement.service';

const file = JSON.parse(
  readFileSync(
    join(__dirname, '..', 'test-utils', 'stripe-wholesale-scenarios.json'),
    'utf8'
  )
) as WholesaleScenarioFile;

describe('ResellerStripeSettlementService: shared scenarios', () => {
  it.each(file.scenarios.map((scenario) => [scenario.name, scenario] as const))(
    '%s',
    async (_name, scenario) => {
      const { db, state } = createWholesaleFakeDb(file, scenario);
      const service = new ResellerStripeSettlementService(
        db as unknown as PrismaService
      );

      const result =
        scenario.event.type === 'checkout'
          ? await service.handleWholesaleCheckoutCompleted(
              scenarioSession(
                file,
                scenario.event.session
              ) as unknown as Stripe.Checkout.Session
            )
          : await service.applyStripeReversal(
              scenario.event.input as unknown as Parameters<
                ResellerStripeSettlementService['applyStripeReversal']
              >[0]
            );

      expectScenarioOutcome(scenario, result, state);
    }
  );

  it('a second delivery of the same paid session is a no-op after the first confirms', async () => {
    const scenario = file.scenarios[0]!;
    const { db, state } = createWholesaleFakeDb(file, scenario);
    const service = new ResellerStripeSettlementService(
      db as unknown as PrismaService
    );
    const session = scenarioSession(
      file,
      {}
    ) as unknown as Stripe.Checkout.Session;

    expect(await service.handleWholesaleCheckoutCompleted(session)).toBe(
      'CONFIRMED'
    );
    expect(await service.handleWholesaleCheckoutCompleted(session)).toBe(
      'DUPLICATE'
    );
    expect(state.audit).toHaveLength(1);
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
    const service = new ResellerStripeSettlementService(
      broken as unknown as PrismaService
    );

    await expect(
      service.handleWholesaleCheckoutCompleted(
        scenarioSession(file, {}) as unknown as Stripe.Checkout.Session
      )
    ).rejects.toThrow('connection lost');
  });
});
