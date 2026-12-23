import {
  PLAN_CHECK_SCHEDULE,
  TRIAL_CHECK_SCHEDULE,
  nextPlanCheckAfter,
} from '@/lib/billing/pro-countdown/plan-check';

const at = (iso: string) => Date.parse(iso);

it('the schedule constant lists the three decided entries', () => {
  expect([...PLAN_CHECK_SCHEDULE]).toEqual([
    '50 * * * *',
    '0 1 * * *',
    '0 4 * * *',
  ]);
});

it.each([
  ['2027-04-08T18:00:00Z', '2027-04-08T18:50:00Z'],
  ['2027-04-09T03:30:00Z', '2027-04-09T03:50:00Z'],
  ['2027-04-09T03:55:00Z', '2027-04-09T04:00:00Z'], // the 04:00 maintenance run beats :50
  ['2027-04-09T04:00:01Z', '2027-04-09T04:50:00Z'],
  ['2027-04-09T00:55:00Z', '2027-04-09T01:00:00Z'], // the 01:00 run beats :50
  ['2027-04-08T18:50:00Z', '2027-04-08T19:50:00Z'], // an exact tick is not "after" itself
  ['2027-12-31T23:55:00Z', '2028-01-01T00:50:00Z'], // year roll-over
  ['2027-02-28T23:55:00Z', '2027-03-01T00:50:00Z'], // month roll-over
  ['2028-02-28T23:55:00Z', '2028-02-29T00:50:00Z'], // leap day
])('with the decided schedule, after %s comes %s', (from, next) => {
  expect(nextPlanCheckAfter(at(from))).toBe(at(next));
});

const TODAY = ['0 1 * * *', '0 4 * * *'];
it.each([
  ['2027-04-08T18:00:00Z', '2027-04-09T01:00:00Z'],
  ['2027-04-09T03:30:00Z', '2027-04-09T04:00:00Z'],
  ['2027-04-09T04:00:01Z', '2027-04-10T01:00:00Z'], // about 21 h: the worst case (F-1)
])("with today's two daily runs, after %s comes %s", (from, next) => {
  expect(nextPlanCheckAfter(at(from), TODAY)).toBe(at(next));
});

it('throws on an expression shape it does not support', () => {
  expect(() => nextPlanCheckAfter(0, ['*/5 * * * *'])).toThrow(
    'Unsupported plan-check cron expression: */5 * * * *'
  );
});

it('the trial schedule is the single hourly :10 run', () => {
  expect([...TRIAL_CHECK_SCHEDULE]).toEqual(['10 * * * *']);
  expect(
    nextPlanCheckAfter(at('2026-12-21T05:09:59.999Z'), TRIAL_CHECK_SCHEDULE)
  ).toBe(at('2026-12-21T05:10:00.000Z'));
  expect(
    nextPlanCheckAfter(at('2026-12-21T23:10:00.000Z'), TRIAL_CHECK_SCHEDULE)
  ).toBe(at('2026-12-22T00:10:00.000Z'));
});
