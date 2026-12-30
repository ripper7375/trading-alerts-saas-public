/**
 * @jest-environment node
 */

/**
 * Order T2a: what `operation-service` keeps by hand must not drift from the web app. Its read models
 * are narrow copies of the root schema, and it reads the settings an Admin writes in the web app.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

jest.mock('@/lib/db/prisma', () => ({ __esModule: true, prisma: {} }));

import { RESELLER_ADMIN_ACTION } from '@/lib/reseller/audit';
import { SAMPLE_CODE_SETTING_DEFINITIONS } from '@/lib/sample-code/config';
import {
  EXEMPT_IDS_KEY,
  TRIAL_ABUSE_SETTINGS,
} from '../../../operation-service/src/trial-abuse/trial-abuse.settings';

const ROOT = resolve(__dirname, '..', '..', '..');
const read = (path: string): string =>
  readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n');

const root = read('prisma/non-market-data/schema.prisma');
const operation = read('operation-service/prisma/schema.prisma');

/** field name -> "Type attributes", whitespace collapsed, comments dropped */
function fields(
  schema: string,
  kind: 'model' | 'enum',
  name: string
): Map<string, string> {
  const match = new RegExp(`\\n${kind} ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(
    schema
  );
  if (match === null) throw new Error(`no ${kind} ${name}`);
  const found = new Map<string, string>();
  for (const raw of match[1]!.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '' || line.startsWith('@@')) continue;
    const [field, ...rest] = line.split(/\s+/);
    found.set(field!, rest.join(' '));
  }
  return found;
}

describe('operation-service read models of the free sample review', () => {
  it.each([
    'SampleCode',
    'TrialGrant',
    'FraudAlert',
    'Payment',
    'TransferOrder',
  ])('%s declares each of its fields as the root does', (name) => {
    const ours = fields(root, 'model', name);
    for (const [field, declaration] of fields(operation, 'model', name)) {
      expect([field, ours.get(field)]).toEqual([field, declaration]);
    }
  });

  it.each(['trialStatus', 'trialEndDate', 'tier', 'role', 'isAffiliate'])(
    'User.%s is declared as the root does',
    (field) => {
      expect(fields(operation, 'model', 'User').get(field)).toBe(
        fields(root, 'model', 'User').get(field)
      );
    }
  );

  it.each(['FraudAlertSeverity', 'FraudAlertStatus', 'TrialStatus'])(
    'enum %s has the same values',
    (name) => {
      expect([...fields(operation, 'enum', name).keys()]).toEqual([
        ...fields(root, 'enum', name).keys(),
      ]);
    }
  );

  it('declares what a new alert needs to be written', () => {
    const alert = fields(operation, 'model', 'FraudAlert');

    // a column with neither a database default nor a client one would fail the insert
    for (const name of ['id', 'status', 'createdAt', 'updatedAt']) {
      expect(alert.get(name)).toMatch(/@default|@updatedAt|@id/);
    }
  });
});

describe('the settings are the same on both sides', () => {
  const web = SAMPLE_CODE_SETTING_DEFINITIONS;

  it('reads the mode an Admin writes', () => {
    expect(TRIAL_ABUSE_SETTINGS.mode).toEqual({
      key: web.trialAbuseMode.key,
      default: web.trialAbuseMode.default,
      options: web.trialAbuseMode.options,
    });
  });

  it.each([
    ['successionDays', 'trialAbuseSuccessionDays'],
    ['maxClusterSize', 'trialAbuseMaxClusterSize'],
    ['minBanClusterSize', 'trialAbuseMinBanClusterSize'],
    ['maxActionsPerDay', 'trialAbuseMaxActionsPerDay'],
  ] as const)('reads %s with the same default and bounds', (ours, theirs) => {
    const { key, default: fallback, min, max } = web[theirs];
    expect(TRIAL_ABUSE_SETTINGS[ours]).toEqual({
      key,
      default: fallback,
      min,
      max,
    });
  });

  it('reads the exempt list of the link check', () => {
    expect(EXEMPT_IDS_KEY).toBe(web.linkCheckExemptUserIds.key);
  });
});

describe('what operation-service keeps by hand for an automatic action (order T2c)', () => {
  const store = read(
    'operation-service/src/trial-abuse/sample-action.store.ts'
  );

  it.each(['entityType', 'entityId', 'action'])(
    'the raw ResellerAuditLog statement names a real column: %s',
    (column) => {
      expect(store).toContain(`"${column}"`);
      expect(fields(root, 'model', 'ResellerAuditLog').get(column)).toMatch(
        /^String/
      );
    }
  );

  it('looks for the two actions the web app writes', () => {
    expect(store).toContain(`'${RESELLER_ADMIN_ACTION.SAMPLE_TRIAL_ENDED}'`);
    expect(store).toContain(`'${RESELLER_ADMIN_ACTION.SAMPLE_TRIAL_RESTORED}'`);
  });

  it('sends the notice of the web action, word for word', () => {
    // only where the two helpers live differs
    const body = (path: string): string =>
      read(path).replace(/from '[^']*email\/i18n\//g, "from 'i18n/");

    expect(body('operation-service/src/trial-abuse/end-notices.ts')).toBe(
      body('lib/sample-code/end-notices.ts')
    );
  });
});
