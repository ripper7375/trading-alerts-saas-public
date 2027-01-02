import type { PrismaService } from '../prisma/prisma.service';

import {
  RemittanceConfigService,
  RemittancePricingUnsetException,
  RemittanceSettingUnsetException,
} from './remittance-config.service';

const VALID: Record<string, string> = {
  remittance_program_enabled: 'true',
  remittance_monthly_retail_price_usd: '20.00',
  remittance_plan_duration_days: '30',
  remittance_fee_pct: '15',
};

function serviceWith(values: Record<string, string> | Error) {
  const findMany = jest.fn(async () => {
    if (values instanceof Error) throw values;
    return Object.entries(values).map(([key, value]) => ({ key, value }));
  });
  const prisma = { systemConfig: { findMany } } as unknown as PrismaService;
  return { service: new RemittanceConfigService(prisma), findMany };
}

async function refusal(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => error
  );
}

describe('RemittanceConfigService', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('returns the pricing figures when all three are stored and valid', async () => {
    const { service } = serviceWith(VALID);
    await expect(service.requirePricing()).resolves.toEqual({
      monthlyRetailPriceUsd: 20,
      planDurationDays: 30,
      feePct: 15,
    });
    await expect(service.isProgramEnabled()).resolves.toBe(true);
  });

  it('asks only for remittance keys', async () => {
    const { service, findMany } = serviceWith(VALID);
    await service.requirePricing();
    const [[query]] = findMany.mock.calls as unknown as [
      [{ where: { key: { in: string[] } } }],
    ];
    expect(query.where.key.in).toHaveLength(11);
    expect(
      query.where.key.in.every((key) => key.startsWith('remittance_'))
    ).toBe(true);
  });

  it.each([
    ['remittance_monthly_retail_price_usd', undefined],
    ['remittance_monthly_retail_price_usd', '20abc'],
    ['remittance_plan_duration_days', '20.5'],
    ['remittance_plan_duration_days', '27'],
    ['remittance_plan_duration_days', '32'],
    ['remittance_fee_pct', undefined],
    ['remittance_fee_pct', '9.99'],
    ['remittance_fee_pct', '20.01'],
  ])('refuses the sale when %s is %s', async (key, value) => {
    const values: Record<string, string> = { ...VALID };
    if (value === undefined) delete values[key];
    else values[key] = value;
    const { service } = serviceWith(values);

    const error = (await refusal(
      service.requirePricing()
    )) as RemittancePricingUnsetException;

    expect(error).toBeInstanceOf(RemittancePricingUnsetException);
    expect(error.getStatus()).toBe(503);
    expect(error.unsetKeys).toEqual([key]);
    expect(error.getResponse()).toMatchObject({
      code: 'REMITTANCE_PRICING_UNSET',
    });
    // the customer is never told which setting is missing
    expect(JSON.stringify(error.getResponse())).not.toContain(key);
  });

  it('returns one operational value, or refuses it', async () => {
    const { service } = serviceWith({
      remittance_default_payment_ttl_minutes: '30',
    });
    await expect(service.requireSetting('paymentTtlMinutes')).resolves.toBe(30);
    await expect(
      service.requireSetting('treasuryTronAddress')
    ).rejects.toBeInstanceOf(RemittanceSettingUnsetException);
  });

  it('fails closed when the database does not answer', async () => {
    const { service } = serviceWith(new Error('connection refused'));
    await expect(service.requirePricing()).rejects.toBeInstanceOf(
      RemittancePricingUnsetException
    );
    await expect(
      service.requireSetting('paymentTtlMinutes')
    ).rejects.toBeInstanceOf(RemittanceSettingUnsetException);
    await expect(service.isProgramEnabled()).resolves.toBe(false);
    await expect(service.getSettings()).rejects.toThrow('connection refused');
  });
});
