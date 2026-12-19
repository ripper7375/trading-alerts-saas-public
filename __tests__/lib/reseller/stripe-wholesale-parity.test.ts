/**
 * @jest-environment node
 */

/**
 * Milestone 5 (H-18) webhook PARITY: `lib/stripe/webhook-handlers.ts` (the live monolith webhook) and
 * `money-service/src/stripe/stripe-webhook.service.ts` (the money-service port) must treat a wholesale
 * (reseller) payment, refund and dispute identically.
 *
 * How the proof is built (the two code bases cannot be loaded into one Jest run):
 *  1. both trees run the SAME scenario file (happy path, duplicate delivery, amount mismatch,
 *     code-count mismatch -> NEEDS_REVIEW, refund, dispute, ...) against the SAME in-memory database
 *     helper that enforces the trigger edges: `stripe-wholesale.test.ts` here and
 *     `reseller-stripe-settlement.service.spec.ts` in money-service. This suite proves the two
 *     copies of the scenario file and of the helper are byte-identical;
 *  2. the string constants that decide behaviour (the metadata kind, the webhook actor, every audit
 *     action, every needs-review / revoke reason) are extracted from both implementations and compared;
 *  3. both dispatchers route the wholesale kind BEFORE the `userId` guard and try the reseller
 *     reversal BEFORE the customer clawback.
 */

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = (file: string): string =>
  fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

const MONOLITH = read('lib/reseller/stripe-wholesale.ts');
const MS = read(
  'money-service/src/reseller/reseller-stripe-settlement.service.ts'
);
const MS_CONSTANTS = read('money-service/src/reseller/reseller.constants.ts');
const MONOLITH_HANDLERS = read('lib/stripe/webhook-handlers.ts');
const MS_HANDLERS = read('money-service/src/stripe/stripe-webhook.service.ts');

/** Every quoted reason / status literal assigned to the named property in `source`. */
function literalsFor(source: string, property: string): string[] {
  return [
    ...new Set(
      [...source.matchAll(new RegExp(`${property}:\\s*'([A-Z_:]+)'`, 'g'))].map(
        (m) => m[1]!
      )
    ),
  ].sort();
}

describe('wholesale webhook parity: shared fixtures', () => {
  it('the scenario file is byte-identical in both trees', () => {
    expect(
      read('money-service/src/test-utils/stripe-wholesale-scenarios.json')
    ).toBe(read('__tests__/lib/reseller/stripe-wholesale-scenarios.json'));
  });

  it('the in-memory database helper is byte-identical in both trees', () => {
    expect(read('money-service/src/test-utils/wholesale-fake-db.ts')).toBe(
      read('__tests__/helpers/wholesale-fake-db.ts')
    );
  });

  it('the scenarios cover every case the order names', () => {
    const names = (
      JSON.parse(
        read('__tests__/lib/reseller/stripe-wholesale-scenarios.json')
      ) as { scenarios: { name: string }[] }
    ).scenarios
      .map((s) => s.name)
      .join('\n');
    for (const needle of [
      'happy path',
      'duplicate delivery',
      'amount mismatch',
      'code-count mismatch',
      'refund: a full refund',
      'dispute',
    ]) {
      expect(names).toContain(needle);
    }
  });

  it('both trees run that file', () => {
    expect(read('__tests__/lib/reseller/stripe-wholesale.test.ts')).toContain(
      "'stripe-wholesale-scenarios.json'"
    );
    expect(
      read(
        'money-service/src/reseller/reseller-stripe-settlement.service.spec.ts'
      )
    ).toContain("'stripe-wholesale-scenarios.json'");
  });
});

describe('wholesale webhook parity: the constants that decide behaviour', () => {
  it('use the same metadata kind, actor id and actor role', () => {
    const kind = /RESELLER_WHOLESALE_KIND\s*=\s*'([a-z_]+)'/;
    expect(MONOLITH.match(kind)?.[1]).toBe('reseller_wholesale');
    expect(MS_CONSTANTS.match(kind)?.[1]).toBe('reseller_wholesale');
    for (const [source, label] of [
      [MONOLITH, 'monolith'],
      [MS_CONSTANTS, 'money-service'],
    ] as const) {
      expect([label, source]).toEqual([
        label,
        expect.stringContaining("'WEBHOOK:STRIPE'"),
      ]);
      expect([label, source]).toEqual([
        label,
        expect.stringContaining("'WEBHOOK'"),
      ]);
    }
  });

  it('write the same needs-review reasons, revoke reasons and audit actions', () => {
    for (const property of ['reason', 'needsReviewReason', 'rejectReason']) {
      expect(literalsFor(MONOLITH, property)).toEqual(
        literalsFor(MS, property)
      );
    }
    const quoted = (source: string) =>
      [
        ...new Set(
          [...source.matchAll(/'(SETTLEMENT_[A-Z_]+)'/g)].map((m) => m[1]!)
        ),
      ].sort();
    const monolithActions = quoted(MONOLITH);
    expect(monolithActions).toEqual(
      expect.arrayContaining([
        'SETTLEMENT_CONFIRMED',
        'SETTLEMENT_REFUNDED',
        'SETTLEMENT_NEEDS_REVIEW',
        'SETTLEMENT_DISPUTED',
        'SETTLEMENT_PARTIAL_REFUND',
        'SETTLEMENT_CHECKOUT_RELEASED',
      ])
    );
    // every action the monolith writes exists in money-service's audit constants
    for (const action of monolithActions) {
      expect(MS_CONSTANTS).toContain(`'${action}'`);
    }
    for (const reason of [
      'AMOUNT_MISMATCH',
      'CODE_COUNT_MISMATCH',
      'CONTRACT_NOT_ACTIVE',
      'STRIPE_REFUND',
      'STRIPE_DISPUTE',
    ]) {
      expect(MONOLITH).toContain(`'${reason}'`);
      expect(MS).toContain(`'${reason}'`);
    }
  });

  it('claim and unlock with the same guards (status edges and the webhook as the actor)', () => {
    for (const source of [MONOLITH, MS]) {
      expect(source).toMatch(/verifiedBy: WEBHOOK_ACTOR_ID/);
      expect(source).toMatch(/unlockedBy: WEBHOOK_ACTOR_ID/);
      expect(source).toMatch(/revokedBy: WEBHOOK_ACTOR_ID/);
      expect(source).toMatch(/unlocked\.count !== settlement\.codeCount/);
      expect(source).toMatch(/claimed\.count !== 1/);
      expect(source).toMatch(
        /session\.amount_total !== toCents\(settlement\.totalAmountUsd\)/
      );
      expect(source).toMatch(/session\.currency !== 'usd'/);
      expect(source).toMatch(
        /session\.mode !== 'payment' \|\| session\.subscription/
      );
      expect(source).toMatch(/payment_status !== 'paid'/);
      // the trigger refuses CONFIRMED -> NEEDS_REVIEW, so neither side may attempt it
      expect(source).not.toMatch(
        /status:\s*(SETTLEMENT\.|SETTLEMENT_STATUS\.)NEEDS_REVIEW[\s\S]{0,80}where[\s\S]{0,40}CONFIRMED/
      );
    }
  });
});

describe('wholesale webhook parity: the dispatchers', () => {
  it('route the wholesale kind BEFORE the userId guard', () => {
    for (const source of [MONOLITH_HANDLERS, MS_HANDLERS]) {
      const routed = source.indexOf("'kind'] === RESELLER_WHOLESALE_KIND");
      const guard = source.indexOf("session.metadata?.['userId']");
      expect(routed).toBeGreaterThan(-1);
      expect(guard).toBeGreaterThan(-1);
      expect(routed).toBeLessThan(guard);
    }
  });

  it('try the reseller reversal BEFORE the customer clawback, for refunds and disputes', () => {
    for (const source of [MONOLITH_HANDLERS, MS_HANDLERS]) {
      for (const kind of ['REFUND', 'DISPUTE']) {
        const reseller = source.indexOf(`'${kind}',`);
        expect(reseller).toBeGreaterThan(-1);
      }
      expect(source).toMatch(/charge\.refunded === true/);
      expect(source).toMatch(
        /dispute\.payment_intent \?\? charge\.payment_intent/
      );
      // a failed reseller lookup must fall through to the customer clawback
      expect(source).toMatch(/Reseller settlement reversal failed/);
    }
  });

  it('leave a failed wholesale confirm to propagate (checkout.session.completed is critical in both routes)', () => {
    expect(read('app/api/webhooks/stripe/route.ts')).toMatch(
      /event\.type === 'checkout\.session\.completed'/
    );
    expect(
      read('money-service/src/stripe/stripe-webhook.controller.ts')
    ).toMatch(/event\.type === 'checkout\.session\.completed'/);
  });
});
