import {
  isWithinOperatingHours,
  localDayAndMonthStart,
} from './remittance-hours';
import { availabilitySchema, operatingHoursSchema } from './remittance.schemas';

const BANGKOK = 'Asia/Bangkok'; // UTC+7, no clock changes
// 2027-01-04 is a Monday.
const at = (iso: string) => new Date(iso);
const HOURS = { mon: [['09:00', '18:00']], tue: [['22:00', '24:00']] };

describe('isWithinOperatingHours', () => {
  const open = (iso: string, holidays: unknown = []) =>
    isWithinOperatingHours(HOURS, holidays, BANGKOK, at(iso));

  it("reads the window in the agent's time zone, start included, end not", () => {
    expect(open('2027-01-04T02:00:00Z')).toBe(true); // Mon 09:00
    expect(open('2027-01-04T01:59:00Z')).toBe(false);
    expect(open('2027-01-04T10:59:00Z')).toBe(true); // Mon 17:59
    expect(open('2027-01-04T11:00:00Z')).toBe(false);
    expect(open('2027-01-05T16:59:00Z')).toBe(true); // Tue 23:59
  });

  it('is closed on a holiday, on an absent day and for unreadable hours', () => {
    expect(open('2027-01-04T05:00:00Z', ['2027-01-04'])).toBe(false);
    expect(open('2027-01-06T05:00:00Z')).toBe(false); // Wednesday
    for (const hours of [{}, null, { mon: 'always' }, { mon: [['9', '18']] }]) {
      expect(
        isWithinOperatingHours(hours, [], BANGKOK, at('2027-01-04T05:00:00Z'))
      ).toBe(false);
    }
    expect(
      isWithinOperatingHours(HOURS, [], 'No/Where', at('2027-01-04T05:00:00Z'))
    ).toBe(false);
  });
});

describe('localDayAndMonthStart', () => {
  it('answers local midnight of the day and of the first of the month', () => {
    expect(localDayAndMonthStart(at('2027-01-04T18:00:00Z'), BANGKOK)).toEqual({
      dayStart: at('2027-01-04T17:00:00Z'), // 5 January, 00:00 in Bangkok
      monthStart: at('2026-12-31T17:00:00Z'),
    });
  });

  it('follows a clock change', () => {
    // Berlin moves from UTC+1 to UTC+2 on 28 March 2027.
    const starts = localDayAndMonthStart(
      at('2027-03-30T12:00:00Z'),
      'Europe/Berlin'
    );

    expect(starts.monthStart).toEqual(at('2027-02-28T23:00:00Z'));
    expect(starts.dayStart).toEqual(at('2027-03-29T22:00:00Z'));
  });
});

describe('the request bodies', () => {
  it('accepts the shape the queue reads and refuses others', () => {
    expect(operatingHoursSchema.safeParse(HOURS).success).toBe(true);
    expect(operatingHoursSchema.safeParse({}).success).toBe(true);
    for (const bad of [
      { monday: [['09:00', '18:00']] },
      { mon: [['18:00', '09:00']] },
      { mon: [['09:00', '09:00']] },
      { mon: [['9:00', '18:00']] },
      { mon: [['24:00', '24:00']] },
    ]) {
      expect(operatingHoursSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('needs at least one change and no unknown field', () => {
    expect(availabilitySchema.safeParse({ isOnline: false }).success).toBe(
      true
    );
    expect(availabilitySchema.safeParse({}).success).toBe(false);
    expect(availabilitySchema.safeParse({ slaPaused: false }).success).toBe(
      false
    );
  });
});
