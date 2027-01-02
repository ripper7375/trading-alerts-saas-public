/**
 * @jest-environment node
 */
/**
 * Parity guard: lib/remittance/config.ts ↔ money-service/src/remittance.
 *
 * 1. The SHARED-BEGIN..SHARED-END block is byte-identical in both services.
 * 2. Both copies are run over valid, missing, malformed and out-of-bounds
 *    inputs, against stated expectations (equal but wrong also fails).
 * 3. RemittanceConfigService parses nothing itself: it calls the rules file.
 *    (It is a NestJS class, which the root Jest cannot load; its own behaviour
 *    is tested in money-service/src/remittance/remittance-config.service.spec.ts.)
 */
import fs from 'fs';
import path from 'path';

import * as web from '@/lib/remittance/config';
import * as money from '../../../money-service/src/remittance/remittance-config.rules';

jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const ROOT = path.resolve(__dirname, '../../..');
const read = (file: string): string =>
  fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');

function sharedBlock(file: string): string {
  const text = read(file);
  const start = text.indexOf('// SHARED-BEGIN');
  const end = text.indexOf('// SHARED-END');
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

/** A public, checksum-valid TRON address (the USDT TRC-20 contract). */
const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

/** Never a number, whatever the key. */
const NOT_NUMBERS = [
  '',
  ' ',
  '\t\n',
  'abc',
  'NaN',
  'Infinity',
  '-Infinity',
  'null',
  'undefined',
];

interface Case {
  valid: Array<[string, boolean | number | string]>;
  invalid: string[];
}

const number = (valid: string[], invalid: string[]): Case => ({
  valid: valid.map((raw) => [raw, Number(raw)]),
  invalid: [...invalid, ...NOT_NUMBERS],
});

const CASES: Record<web.RemittanceSettingName, Case> = {
  programEnabled: {
    valid: [
      ['true', true],
      ['false', false],
    ],
    invalid: ['', 'TRUE', ' true', '1', 'yes', 'on'],
  },
  monthlyRetailPriceUsd: number(
    ['20.00', '20', '1', '1000', '19.5', '23.45'],
    [
      '0.99',
      '0',
      '1000.01',
      '-20',
      '+20',
      '20abc',
      '$20',
      '20,00',
      '20.005',
      '20.',
      '.5',
      '020',
      ' 20',
      '20 ',
      '20\n',
      '1e2',
      '0x14',
      '9'.repeat(400),
    ]
  ),
  planDurationDays: number(
    ['28', '29', '30', '31'],
    ['27', '32', '0', '30.0', '20.5', '30.5', '30abc', '20abc', '-30', ' 30']
  ),
  feePct: number(
    ['10', '20', '15', '12.5', '17.2500'],
    ['9.9999', '20.0001', '0', '15%', '15abc', '20abc', '15.12345', '-15']
  ),
  paymentTtlMinutes: number(['15', '120'], ['14', '121', '30.5', '20abc']),
  slaOperatingSeconds: number(
    ['3600', '21600'],
    ['3599', '21601', '3600.5', '3600s']
  ),
  urgentGraceSeconds: number(['1', '900', '86400'], ['0', '86401', '1.5']),
  appealWindowBusDays: number(['3', '7'], ['2', '8', '5.5', '20abc']),
  proofRetentionDays: number(['1', '90', '3650'], ['0', '3651', '90.5']),
  treasuryTronAddress: {
    valid: [[TRON, TRON]],
    invalid: [
      '',
      ' ',
      `${TRON} `,
      // one wrong character: right shape, wrong checksum
      `${TRON.slice(0, -1)}u`,
      TRON.slice(0, -1),
      '0x41a614f803b6fd780986a42c78ec9c7f77e6ded13c',
    ],
  },
  treasuryWiseInstructionsRef: {
    valid: [
      ['WISE-TREASURY-1', 'WISE-TREASURY-1'],
      ['see runbook section A', 'see runbook section A'],
      ['x', 'x'],
    ],
    invalid: ['', ' ', ' ref', 'ref ', 'line\nbreak', 'a'.repeat(201)],
  },
};

const NAMES = web.REMITTANCE_SETTING_NAMES;
const REQUIRED = NAMES.filter(
  (name): name is web.RemittanceRequiredSettingName => name !== 'programEnabled'
);
const keyOf = (name: web.RemittanceSettingName): string =>
  web.REMITTANCE_SETTING_DEFINITIONS[name].key;

/** Every key stored with its first valid value. */
const fullRows = (): web.RemittanceSettingRow[] =>
  NAMES.map((name) => ({ key: keyOf(name), value: CASES[name].valid[0]![0] }));

describe('remittance config parity (web ↔ money-service)', () => {
  it('the shared rules block is byte-identical', () => {
    expect(
      sharedBlock('money-service/src/remittance/remittance-config.rules.ts')
    ).toBe(sharedBlock('lib/remittance/config.ts'));
  });

  it('defines the same eleven keys, with the program switch the only default', () => {
    expect(money.REMITTANCE_SETTING_DEFINITIONS).toEqual(
      web.REMITTANCE_SETTING_DEFINITIONS
    );
    expect(Object.keys(CASES).sort()).toEqual([...NAMES].sort());
    expect(NAMES).toHaveLength(11);
    expect(web.REMITTANCE_SETTING_DEFINITIONS.programEnabled.default).toBe(
      false
    );
    for (const name of REQUIRED) {
      expect(web.REMITTANCE_SETTING_DEFINITIONS[name].default).toBeNull();
    }
  });

  it.each(NAMES)('%s: valid values read exactly', (name) => {
    for (const [raw, expected] of CASES[name].valid) {
      expect([raw, web.parseRemittanceSettingValue(name, raw)]).toEqual([
        raw,
        expected,
      ]);
      expect([raw, money.parseRemittanceSettingValue(name, raw)]).toEqual([
        raw,
        expected,
      ]);
    }
  });

  it.each(NAMES)(
    '%s: malformed and out-of-bounds values are refused',
    (name) => {
      for (const raw of CASES[name].invalid) {
        expect([raw, web.parseRemittanceSettingValue(name, raw)]).toEqual([
          raw,
          undefined,
        ]);
        expect([raw, money.parseRemittanceSettingValue(name, raw)]).toEqual([
          raw,
          undefined,
        ]);
      }
    }
  );

  it('resolves missing keys the same way: off for the switch, null for the rest', () => {
    const resolved = web.resolveRemittanceSettings([]);
    expect(money.resolveRemittanceSettings([])).toEqual(resolved);
    expect(resolved.programEnabled).toMatchObject({
      value: false,
      source: 'default',
    });
    for (const name of REQUIRED) {
      expect(resolved[name]).toEqual({
        key: keyOf(name),
        value: null,
        source: 'unset',
      });
    }
  });

  it('resolves stored bad values the same way, never to a number', () => {
    const rows = NAMES.map((name) => ({ key: keyOf(name), value: '20abc ' }));
    const resolved = web.resolveRemittanceSettings(rows);
    expect(money.resolveRemittanceSettings(rows)).toEqual(resolved);
    for (const name of NAMES) {
      expect(resolved[name]).toEqual({
        key: keyOf(name),
        value: name === 'programEnabled' ? false : null,
        source: 'invalid',
        invalidStoredValue: '20abc ',
      });
    }
  });

  it('prices a sale only when all three figures are valid', () => {
    const complete = web.resolveRemittanceSettings(fullRows());
    const picked = {
      pricing: {
        monthlyRetailPriceUsd: 20,
        planDurationDays: 28,
        feePct: 10,
      },
    };
    expect(web.pickRemittancePricing(complete)).toEqual(picked);
    expect(money.pickRemittancePricing(complete)).toEqual(picked);

    for (const name of [
      'monthlyRetailPriceUsd',
      'planDurationDays',
      'feePct',
    ] as const) {
      const without = web.resolveRemittanceSettings(
        fullRows().filter((row) => row.key !== keyOf(name))
      );
      const refused = { pricing: null, unsetKeys: [keyOf(name)] };
      expect(web.pickRemittancePricing(without)).toEqual(refused);
      expect(money.pickRemittancePricing(without)).toEqual(refused);
    }
  });

  it('RemittanceConfigService parses nothing itself', () => {
    const service = read(
      'money-service/src/remittance/remittance-config.service.ts'
    );
    expect(service).toContain("from './remittance-config.rules';");
    expect(service).toContain('resolveRemittanceSettings(rows)');
    expect(service).toContain('pickRemittancePricing(settings)');
    expect(service).not.toMatch(/parseFloat|parseInt|Number\(/);
  });

  it('neither copy imports the Reseller program', () => {
    for (const file of [
      'lib/remittance/config.ts',
      'money-service/src/remittance/remittance-config.rules.ts',
      'money-service/src/remittance/remittance-config.service.ts',
    ]) {
      expect(read(file)).not.toMatch(/from ['"][^'"]*reseller/i);
    }
  });
});
