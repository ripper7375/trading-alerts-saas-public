/**
 * @jest-environment node
 */
/**
 * lib/reseller/agreement-template.ts — Schedule A canonical form and SHA-256.
 */

import {
  AGREEMENT_TEMPLATE_VERSION,
  canonicalJson,
  canonicalizeScheduleA,
  computeScheduleASha256,
  formatScheduleASummary,
  type ScheduleATerms,
} from '@/lib/reseller/agreement-template';

// Test fixture values only; real figures come from SystemConfig at contract creation.
const TERMS: ScheduleATerms = {
  agreementTemplateVersion: AGREEMENT_TEMPLATE_VERSION,
  agreementLanguage: 'EN',
  pricingMode: 'CONTRACT_LOCKED',
  startDate: new Date('2027-01-01T00:00:00.000Z'),
  endDate: new Date('2027-12-31T23:59:59.999Z'),
  wholesalePriceUsd: '8.00',
  retailPriceUsd: 20,
  codeDurationDays: 30,
  initialBatchSize: 10,
  maxUnpaidCodes: 10,
  pendingCodeTtlDays: 90,
  remittanceSlaHours: 48,
  viewBonusRatePer1kUsd: '1.5',
  viewBonusCapUsd: 30,
  viewBonusWindowDays: 30,
  minGeoSharePct: 50.01,
  eligibleCountries: ['TH', 'MY', 'VN'],
  governingJurisdiction: 'Wyoming, USA',
  localCourtVenue: 'Bangkok, Thailand',
};

describe('computeScheduleASha256', () => {
  it('is a 64-char lower-case hex digest, stable across calls', () => {
    const hash = computeScheduleASha256(TERMS);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computeScheduleASha256({ ...TERMS })).toBe(hash);
  });

  it('is independent of key order, number/string/Decimal input and country order', () => {
    const decimalLike = { toFixed: (d: number) => (8).toFixed(d) };
    const shuffled: ScheduleATerms = {
      localCourtVenue: TERMS.localCourtVenue,
      governingJurisdiction: TERMS.governingJurisdiction,
      eligibleCountries: ['VN', 'th', 'MY', 'TH'],
      minGeoSharePct: '50.01',
      viewBonusWindowDays: 30,
      viewBonusCapUsd: '30.00',
      viewBonusRatePer1kUsd: 1.5,
      remittanceSlaHours: 48,
      pendingCodeTtlDays: 90,
      maxUnpaidCodes: 10,
      initialBatchSize: 10,
      codeDurationDays: 30,
      retailPriceUsd: '20',
      wholesalePriceUsd: decimalLike,
      endDate: '2027-12-31T23:59:59.999Z',
      startDate: '2027-01-01T00:00:00Z',
      pricingMode: 'CONTRACT_LOCKED',
      agreementLanguage: 'EN',
      agreementTemplateVersion: AGREEMENT_TEMPLATE_VERSION,
    };
    expect(computeScheduleASha256(shuffled)).toBe(
      computeScheduleASha256(TERMS)
    );
  });

  it.each([
    ['wholesale price', { wholesalePriceUsd: '8.01' }],
    ['retail price', { retailPriceUsd: '20.01' }],
    ['bonus rate', { viewBonusRatePer1kUsd: '1.51' }],
    ['bonus cap', { viewBonusCapUsd: '31' }],
    ['batch size', { initialBatchSize: 9 }],
    ['max unpaid', { maxUnpaidCodes: 11 }],
    ['pending ttl', { pendingCodeTtlDays: 91 }],
    ['sla', { remittanceSlaHours: 49 }],
    ['code duration', { codeDurationDays: 31 }],
    ['window', { viewBonusWindowDays: 31 }],
    ['geo share', { minGeoSharePct: '50.02' }],
    ['countries', { eligibleCountries: ['TH', 'MY'] }],
    ['jurisdiction', { governingJurisdiction: 'Delaware, USA' }],
    ['venue', { localCourtVenue: 'Kuala Lumpur, Malaysia' }],
    ['language', { agreementLanguage: 'TH' as const }],
    ['template version', { agreementTemplateVersion: 'v9' }],
    ['start date', { startDate: '2027-01-02T00:00:00.000Z' }],
    ['end date', { endDate: '2028-01-01T00:00:00.000Z' }],
  ])('changes when the %s changes', (_label, change) => {
    expect(computeScheduleASha256({ ...TERMS, ...change })).not.toBe(
      computeScheduleASha256(TERMS)
    );
  });

  it('refuses terms that cannot be a Schedule A figure', () => {
    const bad = (change: Partial<ScheduleATerms>) => () =>
      computeScheduleASha256({ ...TERMS, ...change });
    expect(bad({ wholesalePriceUsd: '8.005' })).toThrow();
    expect(bad({ wholesalePriceUsd: -1 })).toThrow();
    expect(bad({ wholesalePriceUsd: 'free' })).toThrow();
    expect(bad({ codeDurationDays: 30.5 })).toThrow();
    expect(bad({ eligibleCountries: [] })).toThrow();
    expect(bad({ eligibleCountries: ['THA'] })).toThrow();
    expect(bad({ endDate: TERMS.startDate })).toThrow();
    expect(bad({ startDate: 'not a date' })).toThrow();
    expect(bad({ governingJurisdiction: '  ' })).toThrow();
    expect(
      bad({
        pricingMode: 'FOLLOW_SYSTEM_CONFIG' as unknown as 'CONTRACT_LOCKED',
      })
    ).toThrow();
    expect(bad({ agreementLanguage: 'FR' as unknown as 'EN' })).toThrow();
  });
});

describe('canonicalizeScheduleA / canonicalJson', () => {
  it('normalizes money to two decimals, countries sorted unique, dates to ISO', () => {
    const c = canonicalizeScheduleA({
      ...TERMS,
      eligibleCountries: ['vn', 'TH', 'th'],
    });
    expect(c.wholesalePriceUsd).toBe('8.00');
    expect(c.retailPriceUsd).toBe('20.00');
    expect(c.viewBonusRatePer1kUsd).toBe('1.50');
    expect(c.minGeoSharePct).toBe('50.01');
    expect(c.eligibleCountries).toEqual(['TH', 'VN']);
    expect(c.startDate).toBe('2027-01-01T00:00:00.000Z');
  });

  it('sorts object keys, keeps array order, drops undefined, has no whitespace', () => {
    expect(canonicalJson({ b: 1, a: [3, { d: 1, c: 2 }], u: undefined })).toBe(
      '{"a":[3,{"c":2,"d":1}],"b":1}'
    );
  });
});

describe('formatScheduleASummary', () => {
  it('lists the figures in agreement order with currency codes, not symbols', () => {
    const lines = formatScheduleASummary(TERMS);
    const byLabel = Object.fromEntries(lines.map((l) => [l.label, l.value]));
    expect(byLabel['Wholesale price per code']).toBe('USD 8.00');
    expect(byLabel['Retail MSRP floor']).toBe('USD 20.00');
    expect(byLabel['Term']).toBe('2027-01-01 to 2027-12-31 (UTC)');
    expect(byLabel['Eligible countries']).toBe('MY, TH, VN');
    expect(lines.some((l) => l.value.includes('$'))).toBe(false);
    expect(lines[0]).toEqual({
      label: 'Template',
      value: `${AGREEMENT_TEMPLATE_VERSION} (EN)`,
    });
  });
});
