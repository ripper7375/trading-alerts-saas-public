import {
  classifyEndChange,
  derivePhase,
} from '@/lib/billing/pro-countdown/phase';
import type { ActiveProCountdownSnapshot } from '@/lib/billing/pro-countdown/types';

const snap: ActiveProCountdownSnapshot = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
};

it.each([
  ['2027-04-05T17:59:59.999Z', 'RUNNING'],
  ['2027-04-05T18:00:00.000Z', 'EXPIRING'],
  ['2027-04-08T17:59:59.999Z', 'EXPIRING'],
  ['2027-04-08T18:00:00.000Z', 'ENDED'],
  ['2027-04-08T18:49:59.999Z', 'ENDED'],
  ['2027-04-08T18:50:00.000Z', 'SWITCHING'],
])('derivePhase at %s is %s', (at, phase) => {
  expect(derivePhase(snap, Date.parse(at))).toBe(phase);
});

const H = 3_600_000;
const D = 24 * H;
const t = Date.parse('2027-04-08T18:00:00Z');

it.each([
  [0, { kind: 'NONE' }],
  [59 * 60_000, { kind: 'NONE' }],
  [H, { kind: 'ADDED', amount: { unit: 'hour', value: 1 } }],
  [23 * H, { kind: 'ADDED', amount: { unit: 'hour', value: 23 } }],
  [D, { kind: 'ADDED', amount: { unit: 'day', value: 1 } }],
  [30 * D, { kind: 'ADDED', amount: { unit: 'day', value: 30 } }],
  // a code redeemed after zero carries the lapsed hours (F-5)
  [30 * D + 20 * H, { kind: 'ADDED', amount: { unit: 'day', value: 30 } }],
  [-1, { kind: 'MOVED_BACK' }],
])('classifyEndChange(delta %i ms)', (delta, expected) => {
  expect(classifyEndChange(t, t + delta)).toEqual(expected);
});
