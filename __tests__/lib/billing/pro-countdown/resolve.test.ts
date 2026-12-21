import { resolveProCountdown } from '@/lib/billing/pro-countdown/resolve';
import { PRO_COUNTDOWN_SNAPSHOT_KEYS } from '@/lib/billing/pro-countdown/types';

const NOW = Date.parse('2026-12-21T05:44:18.000Z');

type Row = NonNullable<
  Parameters<typeof resolveProCountdown>[0]['subscription']
>;

const codeRow = (over: Partial<Row> = {}): Row => ({
  status: 'ACTIVE',
  billingProvider: 'RESELLER_CODE',
  dLocalPaymentId: null,
  stripeSubscriptionId: null,
  expiresAt: new Date('2027-04-08T18:00:00.000Z'),
  ...over,
});

const pro = { tier: 'PRO' };

const NONE_SNAPSHOT = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'NONE',
  endsAt: null,
  expiringAt: null,
  accessEndsAt: null,
};

const ACTIVE_SNAPSHOT = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
};

describe('resolveProCountdown', () => {
  it('ACTIVE for a running Reseller-code plan', () => {
    expect(
      resolveProCountdown({ user: pro, subscription: codeRow(), nowMs: NOW })
    ).toEqual({ snapshot: ACTIVE_SNAPSHOT, anomaly: null });
  });

  it('accepts expiresAt as an ISO string', () => {
    expect(
      resolveProCountdown({
        user: pro,
        subscription: codeRow({ expiresAt: '2027-04-08T18:00:00.000Z' }),
        nowMs: NOW,
      })
    ).toEqual({ snapshot: ACTIVE_SNAPSHOT, anomaly: null });
  });

  it('stays ACTIVE after the end date while the row is still ACTIVE (grace)', () => {
    const { snapshot } = resolveProCountdown({
      user: pro,
      subscription: codeRow({
        expiresAt: new Date('2026-12-21T05:00:00.000Z'),
      }),
      nowMs: NOW,
    });
    expect(snapshot.state).toBe('ACTIVE');
    expect(snapshot.accessEndsAt).toBe('2026-12-21T05:50:00.000Z');
    expect(Date.parse(snapshot.accessEndsAt as string)).toBeGreaterThan(
      Date.parse(snapshot.endsAt as string)
    );
  });

  it.each<[string, { tier: string } | null, Row | null]>([
    ['a FREE user', { tier: 'FREE' }, codeRow()],
    ['no user row', null, codeRow()],
    ['no subscription row (a trial with no code)', pro, null],
    [
      'a card plan',
      pro,
      codeRow({ billingProvider: 'STRIPE', stripeSubscriptionId: 'sub_1' }),
    ],
    [
      'dLocal',
      pro,
      codeRow({ billingProvider: 'DLOCAL', dLocalPaymentId: 'pay_1' }),
    ],
    ['bank transfer', pro, codeRow({ billingProvider: 'BANK_TRANSFER' })],
    ['Skrill', pro, codeRow({ billingProvider: 'SKRILL' })],
    ['RESELLER_COMP', pro, codeRow({ billingProvider: 'RESELLER_COMP' })],
    ['an empty provider', pro, codeRow({ billingProvider: '' })],
    [
      'a RESELLER_CODE row that still carries a Stripe subscription id',
      pro,
      codeRow({ stripeSubscriptionId: 'sub_1' }),
    ],
  ])('NONE with no anomaly for %s', (_name, user, subscription) => {
    expect(resolveProCountdown({ user, subscription, nowMs: NOW })).toEqual({
      snapshot: NONE_SNAPSHOT,
      anomaly: null,
    });
  });

  it('NONE with CODE_PLAN_NOT_ACTIVE for a CANCELED code row while the tier is PRO', () => {
    expect(
      resolveProCountdown({
        user: pro,
        subscription: codeRow({ status: 'CANCELED' }),
        nowMs: NOW,
      })
    ).toEqual({ snapshot: NONE_SNAPSHOT, anomaly: 'CODE_PLAN_NOT_ACTIVE' });
  });

  it.each([null, 'not-a-date'])(
    'NONE with CODE_PLAN_NO_END_DATE for expiresAt %p',
    (expiresAt) => {
      expect(
        resolveProCountdown({
          user: pro,
          subscription: codeRow({ expiresAt }),
          nowMs: NOW,
        })
      ).toEqual({ snapshot: NONE_SNAPSHOT, anomaly: 'CODE_PLAN_NO_END_DATE' });
    }
  );

  it('the snapshot never carries more than the contract keys', () => {
    const keys = [...PRO_COUNTDOWN_SNAPSHOT_KEYS].sort();
    const active = resolveProCountdown({
      user: pro,
      subscription: codeRow(),
      nowMs: NOW,
    });
    const none = resolveProCountdown({
      user: { tier: 'FREE' },
      subscription: null,
      nowMs: NOW,
    });
    expect(Object.keys(active.snapshot).sort()).toEqual(keys);
    expect(Object.keys(none.snapshot).sort()).toEqual(keys);
  });
});
