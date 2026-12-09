/**
 * @jest-environment node
 */

/**
 * WP-P1: the additive columns for provider-neutral prepaid plans, declared in
 * the root schema, hand-mirrored in money-service, listed in the unit-test
 * stubs, and added by ONE migration that Davin applies (the Executor never
 * applies a migration to a live database).
 *
 *   Subscription.billingProvider   'DLOCAL' | 'BANK_TRANSFER' | 'SKRILL' | null
 *   Subscription.prepaidReference  the provider's own reference for the plan
 *   Payment.paidAt / refundedAt    when the money arrived / went back
 *   Invoice.planType               'FOUR_MONTH' | 'YEARLY' | ... for revenue SQL
 *   Invoice.refundedAt / disputedAt
 */

import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const MIGRATION =
  'prisma/migrations/20261210000000_add_prepaid_provider_fields';

/** model -> column -> [Prisma declaration, SQL type, TypeScript type] */
const COLUMNS: Record<string, Record<string, [string, string, string]>> = {
  Subscription: {
    billingProvider: ['String?', 'TEXT', 'string | null'],
    prepaidReference: ['String?', 'TEXT', 'string | null'],
  },
  Payment: {
    paidAt: ['DateTime?', 'TIMESTAMP(3)', 'Date | null'],
    refundedAt: ['DateTime?', 'TIMESTAMP(3)', 'Date | null'],
  },
  Invoice: {
    planType: ['String?', 'TEXT', 'string | null'],
    refundedAt: ['DateTime?', 'TIMESTAMP(3)', 'Date | null'],
    disputedAt: ['DateTime?', 'TIMESTAMP(3)', 'Date | null'],
  },
};

function modelFields(schema: string, model: string): Map<string, string> {
  const match = new RegExp(`\\nmodel ${model} \\{\\n([\\s\\S]*?)\\n\\}`).exec(
    schema
  );
  if (match === null) throw new Error(`no model ${model}`);
  const fields = new Map<string, string>();
  for (const raw of match[1]!.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '' || line.startsWith('@@')) continue;
    const [name, ...rest] = line.split(/\s+/);
    fields.set(name!, rest.join(' '));
  }
  return fields;
}

const rootSchema = read('prisma/non-market-data/schema.prisma');
const moneySchema = read('money-service/prisma/schema.prisma');
const stubs = read('types/prisma-stubs.d.ts');

describe.each(Object.entries(COLUMNS))(
  '%s: the WP-P1 columns',
  (model, cols) => {
    const root = modelFields(rootSchema, model);
    const money = modelFields(moneySchema, model);
    const body = new RegExp(
      `export interface ${model} \\{\\n([\\s\\S]*?)\\n  \\}`
    ).exec(stubs);

    it.each(Object.entries(cols))(
      '%s is declared the same way in the root and money-service schemas',
      (name, [prismaType]) => {
        expect(root.get(name)).toBe(prismaType);
        expect(money.get(name)).toBe(prismaType);
      }
    );

    // The stubs carry no Invoice interface (nothing in the unit tests names it).
    const stubbed = model !== 'Invoice';
    (stubbed
      ? it.each(Object.entries(cols))
      : it.skip.each(Object.entries(cols)))(
      'the stubs declare %s',
      (name, [, , tsType]) => {
        expect(body).not.toBeNull();
        expect(body![1]).toContain(`    ${name}: ${tsType};`);
      }
    );

    it('money-service still declares every field as the root does', () => {
      for (const [name, declaration] of money) {
        expect({ name, declaration: root.get(name) }).toEqual({
          name,
          declaration,
        });
      }
    });
  }
);

describe('operation-service keeps its narrow Subscription model', () => {
  it('does not declare the new columns', () => {
    const operation = modelFields(
      read('operation-service/prisma/schema.prisma'),
      'Subscription'
    );
    for (const name of ['billingProvider', 'prepaidReference']) {
      expect(operation.has(name)).toBe(false);
    }
  });
});

describe('the migration', () => {
  const sql = read(`${MIGRATION}/migration.sql`);
  const statements = sql
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n');

  it('adds exactly the new columns to the three tables, and nothing else', () => {
    const added: Record<string, Record<string, string>> = {};
    for (const alter of statements.matchAll(/ALTER TABLE "(\w+)" ([^;]+);/g)) {
      const table = alter[1]!;
      added[table] = {};
      for (const col of alter[2]!.matchAll(/ADD COLUMN\s+"(\w+)"\s+([^,]+)/g)) {
        added[table]![col[1]!] = col[2]!.trim();
      }
    }
    expect(added).toEqual(
      Object.fromEntries(
        Object.entries(COLUMNS).map(([model, cols]) => [
          model,
          Object.fromEntries(
            Object.entries(cols).map(([name, [, sqlType]]) => [name, sqlType])
          ),
        ])
      )
    );
    expect(statements).not.toMatch(
      /\b(DROP|UPDATE|DELETE|CREATE INDEX|ADD CONSTRAINT|NOT NULL)\b/i
    );
  });

  it('sorts after the migration that came before it, so Prisma applies it after that one', () => {
    const names = readdirSync(resolve(ROOT, 'prisma/migrations'));
    expect(names).toContain(MIGRATION.split('/').pop());
    const previous = '20261114000000_add_trendline_context_tables';
    expect(names).toContain(previous);
    expect(MIGRATION.split('/').pop()! > previous).toBe(true);
  });

  it('states the rollout order, a rollback and the pre-check in its header', () => {
    expect(sql).toMatch(/NOT APPLIED by the Executor/);
    expect(sql).toMatch(/Rollout order: apply this migration FIRST/);
    expect(sql).toMatch(/Rollback/);
    expect(sql).toMatch(/expect ZERO rows/);
  });
});
