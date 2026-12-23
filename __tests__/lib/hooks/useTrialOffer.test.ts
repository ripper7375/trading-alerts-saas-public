import { trialOfferFrom } from '@/lib/hooks/useTrialOffer';
import { gmtOffsetLabel } from '@/lib/i18n/format-datetime';

const NOW = new Date('2026-12-12T00:00:00.000Z').getTime();

describe('trialOfferFrom (what the pricing page may say about the trial)', () => {
  it('offers it to an account the server says may have it', () => {
    expect(trialOfferFrom({ trial: { eligibleForCardTrial: true } })).toEqual({
      phase: 'eligible',
    });
  });

  it('knows a card trial that is running, by Stripe’s end date', () => {
    const offer = trialOfferFrom(
      {
        displayState: 'TRIALING',
        subscription: { trialEnd: '2026-12-15T10:00:00.000Z' },
        trial: { eligibleForCardTrial: false },
      },
      NOW
    );
    expect(offer).toEqual({
      phase: 'in_trial',
      endsAt: new Date('2026-12-15T10:00:00.000Z'),
      hasCardSubscription: true,
    });
  });

  it('knows a card subscription even when Stripe’s end date could not be read', () => {
    expect(
      trialOfferFrom(
        {
          displayState: 'TRIALING',
          subscription: { provider: 'STRIPE', trialEnd: null },
          trial: { status: 'ACTIVE', endsAt: '2026-12-15T10:00:00.000Z' },
        },
        NOW
      )
    ).toMatchObject({ phase: 'in_trial', hasCardSubscription: true });
  });

  it('knows a no-card trial that is running, by the account’s end date', () => {
    const offer = trialOfferFrom(
      {
        displayState: 'ACTIVE',
        subscription: null,
        trial: { status: 'ACTIVE', endsAt: '2026-12-16T01:00:00.000Z' },
      },
      NOW
    );
    expect(offer).toEqual({
      phase: 'in_trial',
      endsAt: new Date('2026-12-16T01:00:00.000Z'),
      hasCardSubscription: false,
    });
  });

  it.each([
    ['a trial with no end date to show', { displayState: 'TRIALING' }],
    [
      'an end date that is not a date',
      { displayState: 'TRIALING', subscription: { trialEnd: 'soon' } },
    ],
    [
      'an account that used its trial and is a plain subscriber',
      { displayState: 'ACTIVE', trial: { status: 'CONVERTED' } },
    ],
    ['an empty answer', {}],
    [
      'a card trial whose end has passed',
      {
        displayState: 'TRIALING',
        subscription: { trialEnd: '2026-12-11T23:59:59.000Z' },
      },
    ],
    [
      'a no-card trial whose end has passed',
      {
        displayState: 'ACTIVE',
        trial: { status: 'ACTIVE', endsAt: '2026-12-01T00:00:00.000Z' },
      },
    ],
    [
      'a trial that ends this very instant',
      {
        displayState: 'TRIALING',
        subscription: { trialEnd: '2026-12-12T00:00:00.000Z' },
      },
    ],
  ])('says nothing about the trial for %s', (_name, source) => {
    expect(trialOfferFrom(source, NOW)).toEqual({ phase: 'none' });
  });
});

describe('gmtOffsetLabel', () => {
  const at = '2026-12-12T00:00:00.000Z';

  it.each([
    ['Asia/Bangkok', 'GMT+7'],
    ['America/New_York', 'GMT-5'],
    ['Asia/Kolkata', 'GMT+5:30'],
    ['UTC', 'GMT+0'],
  ])('%s is %s', (zone, expected) => {
    expect(gmtOffsetLabel(at, zone)).toBe(expected);
  });

  it('follows daylight saving at that date', () => {
    expect(gmtOffsetLabel('2026-07-01T00:00:00.000Z', 'America/New_York')).toBe(
      'GMT-4'
    );
  });

  it('is empty for a zone or a date it cannot use', () => {
    expect(gmtOffsetLabel(at, 'Not/AZone')).toBe('');
    expect(gmtOffsetLabel('nope', 'UTC')).toBe('');
  });
});
