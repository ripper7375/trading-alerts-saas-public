/**
 * @jest-environment node
 */
/** The web readers of the remittance settings: every failure refuses. */
import {
  getRemittanceSettings,
  isRemittanceProgramEnabled,
  RemittancePricingUnsetError,
  RemittanceSettingUnsetError,
  requireRemittancePricing,
  requireRemittanceSetting,
} from '@/lib/remittance/config';

jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const VALID: Record<string, string> = {
  remittance_program_enabled: 'true',
  remittance_monthly_retail_price_usd: '20.00',
  remittance_plan_duration_days: '30',
  remittance_fee_pct: '15',
};

type Client = Parameters<typeof requireRemittancePricing>[0];

function clientWith(values: Record<string, string> | Error): Client {
  return {
    systemConfig: {
      findMany: jest.fn(async () => {
        if (values instanceof Error) throw values;
        return Object.entries(values).map(([key, value]) => ({ key, value }));
      }),
    },
  } as unknown as Client;
}

describe('lib/remittance/config readers', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('returns the pricing figures when all three are stored and valid', async () => {
    await expect(requireRemittancePricing(clientWith(VALID))).resolves.toEqual({
      monthlyRetailPriceUsd: 20,
      planDurationDays: 30,
      feePct: 15,
    });
    await expect(isRemittanceProgramEnabled(clientWith(VALID))).resolves.toBe(
      true
    );
  });

  it('refuses the sale while the fee is not set, as after the seed migration', async () => {
    const seeded = {
      remittance_monthly_retail_price_usd: '20.00',
      remittance_plan_duration_days: '30',
    };
    const refused = requireRemittancePricing(clientWith(seeded));
    await expect(refused).rejects.toBeInstanceOf(RemittancePricingUnsetError);
    await expect(refused).rejects.toMatchObject({
      code: 'REMITTANCE_PRICING_UNSET',
      status: 503,
      unsetKeys: ['remittance_fee_pct'],
    });
  });

  it('keeps the program off with no row', async () => {
    await expect(isRemittanceProgramEnabled(clientWith({}))).resolves.toBe(
      false
    );
  });

  it('returns one operational value, or refuses it', async () => {
    const client = clientWith({ remittance_default_payment_ttl_minutes: '30' });
    await expect(
      requireRemittanceSetting('paymentTtlMinutes', client)
    ).resolves.toBe(30);
    await expect(
      requireRemittanceSetting('proofRetentionDays', client)
    ).rejects.toMatchObject({
      code: 'REMITTANCE_CONFIG_UNSET',
      key: 'remittance_proof_retention_days',
    });
  });

  it('fails closed when the database does not answer', async () => {
    const down = clientWith(new Error('connection refused'));
    await expect(requireRemittancePricing(down)).rejects.toBeInstanceOf(
      RemittancePricingUnsetError
    );
    await expect(
      requireRemittanceSetting('paymentTtlMinutes', down)
    ).rejects.toBeInstanceOf(RemittanceSettingUnsetError);
    await expect(isRemittanceProgramEnabled(down)).resolves.toBe(false);
    await expect(getRemittanceSettings(down)).rejects.toThrow(
      'connection refused'
    );
  });
});
