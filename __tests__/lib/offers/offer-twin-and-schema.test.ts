/**
 * @jest-environment node
 */

/**
 * The offer rules and flag exist twice (web app and money-service) and must stay byte-identical;
 * the PrivateOffer model exists twice too, and its migration carries the two partial unique
 * indexes Prisma cannot express.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

describe('byte copies', () => {
  it.each(['offer-flag.ts', 'offer-rules.ts'])(
    'money-service/src/stripe/%s equals lib/offers/%s',
    (file) => {
      expect(read(`money-service/src/stripe/${file}`)).toBe(
        read(`lib/offers/${file}`)
      );
    }
  );
});

function modelBody(schema: string): string {
  const match = /\nmodel PrivateOffer \{\n([\s\S]*?)\n\}/.exec(schema);
  if (match === null) throw new Error('no model PrivateOffer');
  return match[1]!
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n');
}

describe('PrivateOffer schema', () => {
  const root = read('prisma/non-market-data/schema.prisma');
  const money = read('money-service/prisma/schema.prisma');

  it('is the same model in both schemas', () => {
    expect(modelBody(money)).toBe(modelBody(root));
  });

  it('has the fields the rules and the webhook use', () => {
    const body = modelBody(root);
    for (const field of [
      'userId',
      'batchId',
      'priceUsd',
      'status',
      'expiresAt',
      'redeemedAt',
      'stripeSessionId',
      'createdBy',
    ]) {
      expect(body).toMatch(new RegExp(`^${field}\\s`, 'm'));
    }
  });
});

describe('migration 20261214000000_add_private_offer', () => {
  const sql = read(
    'prisma/migrations/20261214000000_add_private_offer/migration.sql'
  );

  it('creates only the PrivateOffer table (additive)', () => {
    expect(sql.match(/CREATE TABLE/g)).toHaveLength(1);
    expect(sql).toContain('CREATE TABLE "PrivateOffer"');
    expect(sql).not.toMatch(/ALTER TABLE|DROP TABLE "(?!PrivateOffer)/);
  });

  it('allows one ACTIVE and one REDEEMED offer per user', () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "PrivateOffer_one_active_per_user"[^;]*WHERE "status" = 'ACTIVE'/
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "PrivateOffer_one_redeemed_per_user"[^;]*WHERE "status" = 'REDEEMED'/
    );
  });

  it('says it is not applied by the Executor', () => {
    expect(sql).toContain('NOT APPLIED by the Executor');
  });
});
