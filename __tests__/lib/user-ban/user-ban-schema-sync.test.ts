/**
 * @jest-environment node
 */

/**
 * User-ban system (UB-1a): the root schema is the source of truth; operation-service mirrors every
 * new enum and model, money-service mirrors only `AccountStatus` and `User.accountStatus`. This test
 * fails when a mirror drifts, and pins the shape of the three migrations (which Davin applies).
 */

import { readdirSync, readFileSync } from 'fs';
import { resolve } from 'path';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const ENUMS = [
  'AccountStatus',
  'BanCaseStatus',
  'BanTrigger',
  'SignalSeverity',
];

/** table name per model, in the order of design section 13 */
const MODELS: Record<string, string> = {
  UserBanCase: 'user_ban_cases',
  SecuritySignal: 'security_signals',
  UserBanAppeal: 'user_ban_appeals',
  UserBanAuditLog: 'user_ban_audit_log',
  DeviceRecord: 'device_records',
  DeviceUserLink: 'device_user_links',
  BlockedIdentity: 'blocked_identities',
  SignupBlockEvent: 'signup_block_events',
  SignupAllowance: 'signup_allowances',
};

/** every table that stores a keyed hash also stores the id of the key it was made with (UB-D20) */
const HASHED = [
  'SecuritySignal',
  'DeviceRecord',
  'DeviceUserLink',
  'BlockedIdentity',
  'SignupBlockEvent',
  'SignupAllowance',
];

interface Body {
  fields: Map<string, string>;
  attributes: string[];
}

function body(schema: string, kind: 'model' | 'enum', name: string): string {
  const match = new RegExp(`\\n${kind} ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(
    schema
  );
  if (match === null) throw new Error(`no ${kind} ${name}`);
  return match[1]!;
}

function parse(text: string): Body {
  const fields = new Map<string, string>();
  const attributes: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '') continue;
    if (line.startsWith('@@')) {
      attributes.push(line.replace(/\s+/g, ' '));
      continue;
    }
    const [name, ...rest] = line.split(/\s+/);
    fields.set(name!, rest.join(' '));
  }
  return { fields, attributes: attributes.sort() };
}

const model = (schema: string, name: string): Body =>
  parse(body(schema, 'model', name));
const enumValues = (schema: string, name: string): string[] => [
  ...parse(body(schema, 'enum', name)).fields.keys(),
];

const root = read('prisma/non-market-data/schema.prisma');
const operation = read('operation-service/prisma/schema.prisma');
const money = read('money-service/prisma/schema.prisma');

describe('root schema: the user-ban models', () => {
  it('declares the four enums', () => {
    expect(enumValues(root, 'AccountStatus')).toEqual([
      'ACTIVE',
      'BANNED',
      'TERMINATED',
    ]);
    expect(enumValues(root, 'BanCaseStatus')).toEqual([
      'OPEN',
      'APPEALED',
      'UNBANNED',
      'TERMINATED',
    ]);
    expect(enumValues(root, 'BanTrigger')).toEqual([
      'AUTO_CRITICAL',
      'AUTO_SCORE',
      'MANUAL_ADMIN',
    ]);
    expect(enumValues(root, 'SignalSeverity')).toEqual([
      'INFO',
      'LOW',
      'MEDIUM',
      'HIGH',
      'CRITICAL',
    ]);
  });

  it('gives every account the status ACTIVE and indexes it', () => {
    const user = model(root, 'User');

    expect(user.fields.get('accountStatus')).toBe(
      'AccountStatus @default(ACTIVE)'
    );
    expect(user.attributes).toContain('@@index([accountStatus])');
  });

  it.each(Object.entries(MODELS))('maps %s to %s', (name, table) => {
    expect(model(root, name).attributes).toContain(`@@map("${table}")`);
  });

  it.each(HASHED)('stores the key id next to the hashes of %s', (name) => {
    expect(model(root, name).fields.get('kid')).toBe('String');
  });

  it('has no relation to User: the evidence and the denylist survive a purge', () => {
    for (const name of Object.keys(MODELS)) {
      for (const declaration of model(root, name).fields.values()) {
        expect(declaration).not.toMatch(/@relation/);
      }
    }
  });
});

describe('operation-service mirrors the user-ban schema', () => {
  it.each(ENUMS)('mirrors enum %s', (name) => {
    expect(enumValues(operation, name)).toEqual(enumValues(root, name));
  });

  it('mirrors User.accountStatus and its index', () => {
    const mirror = model(operation, 'User');

    expect(mirror.fields.get('accountStatus')).toBe(
      model(root, 'User').fields.get('accountStatus')
    );
    expect(mirror.attributes).toContain('@@index([accountStatus])');
  });

  it.each(Object.keys(MODELS))('mirrors model %s field for field', (name) => {
    const theirs = model(operation, name);
    const ours = model(root, name);

    expect([...theirs.fields.keys()]).toEqual([...ours.fields.keys()]);
    for (const [field, declaration] of ours.fields) {
      expect([field, theirs.fields.get(field)]).toEqual([field, declaration]);
    }
    expect(theirs.attributes).toEqual(ours.attributes);
  });
});

describe('money-service mirrors only the account status', () => {
  it('mirrors enum AccountStatus', () => {
    expect(enumValues(money, 'AccountStatus')).toEqual(
      enumValues(root, 'AccountStatus')
    );
  });

  it('mirrors User.accountStatus', () => {
    expect(model(money, 'User').fields.get('accountStatus')).toBe(
      model(root, 'User').fields.get('accountStatus')
    );
  });

  it('declares none of the other user-ban models or enums', () => {
    for (const name of Object.keys(MODELS)) {
      expect(money).not.toMatch(new RegExp(`\\nmodel ${name} \\{`));
    }
    for (const name of ENUMS.filter((entry) => entry !== 'AccountStatus')) {
      expect(money).not.toMatch(new RegExp(`\\nenum ${name} \\{`));
    }
  });
});

describe('the three user-ban migrations', () => {
  const PART_1 = '_user_ban_account_status';
  const PART_2 = '_user_ban_tables';
  const PART_3 = '_grant_user_ban_tables';

  const folders = readdirSync(resolve(ROOT, 'prisma/migrations'), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const folder = (suffix: string): string => {
    // the name without its 14-digit timestamp: `_user_ban_tables` must not match `_grant_user_ban_tables`
    const found = folders.filter(
      (name) => name.replace(/^\d{14}/, '') === suffix
    );
    expect(found).toHaveLength(1);
    return found[0]!;
  };
  const sql = (suffix: string): string =>
    read(`prisma/migrations/${folder(suffix)}/migration.sql`);
  const code = (suffix: string): string =>
    sql(suffix).replace(/^\s*--.*$/gm, '');

  it('are applied in order: account status, tables, grants', () => {
    const order = [PART_1, PART_2, PART_3].map((suffix) =>
      folders.indexOf(folder(suffix))
    );

    expect(order).toEqual([...order].sort((a, b) => a - b));
    // nothing sorts between them: Davin can apply the three as one run
    expect(order[1]! - order[0]!).toBe(1);
    expect(order[2]! - order[1]!).toBe(1);
  });

  it('adds the column with a constant default and nothing else, in part 1', () => {
    const statements = code(PART_1);

    expect(statements).toContain(
      `ALTER TABLE "User" ADD COLUMN     "accountStatus" "AccountStatus" NOT NULL DEFAULT 'ACTIVE';`
    );
    expect(statements).toContain(
      "CREATE TYPE \"AccountStatus\" AS ENUM ('ACTIVE', 'BANNED', 'TERMINATED');"
    );
    expect(statements).not.toMatch(/\b(DROP|DELETE|UPDATE|TRUNCATE|REVOKE)\b/);
    expect(statements.match(/\bCREATE TABLE\b/g)).toBeNull();
  });

  it('creates the nine tables and no foreign key, in part 2', () => {
    const statements = code(PART_2);
    const created = [...statements.matchAll(/^CREATE TABLE "(\w+)"/gm)].map(
      (match) => match[1]
    );

    expect(created.sort()).toEqual(Object.values(MODELS).sort());
    expect(statements).not.toMatch(/\b(FOREIGN KEY|REFERENCES)\b/);
    expect(statements).not.toMatch(/\b(DROP|DELETE|UPDATE|TRUNCATE)\b/);
  });

  it.each([PART_1, PART_2, PART_3])(
    'says it is not applied by the Executor and how to roll back (%s)',
    (suffix) => {
      expect(sql(suffix)).toMatch(/NOT APPLIED by the Executor/);
      expect(sql(suffix)).toMatch(/^-- Rollback/m);
    }
  );
});
