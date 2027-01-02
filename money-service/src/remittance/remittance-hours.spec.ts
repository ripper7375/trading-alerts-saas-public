import {
  computeSlaDeadline,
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

describe('computeSlaDeadline', () => {
  const week = (windows: Array<[string, string]>) => ({
    mon: windows,
    tue: windows,
    wed: windows,
    thu: windows,
    fri: windows,
  });
  const bangkok = {
    timezone: 'Asia/Bangkok',
    operatingHoursJson: week([['09:00', '18:00']]) as unknown,
    holidaysJson: [] as unknown,
    acceptsOffHours: false,
  };
  const THREE_HOURS = 3 * 3600;
  const deadline = (
    at: string,
    agent: Partial<typeof bangkok> = {},
    seconds = THREE_HOURS
  ): string =>
    computeSlaDeadline(
      new Date(at),
      { ...bangkok, ...agent },
      seconds
    ).toISOString();

  // 2027-01-05 is a Tuesday; Bangkok is UTC+7.
  it('counts straight through an open afternoon', () => {
    expect(deadline('2027-01-05T03:00:00.000Z')).toBe(
      '2027-01-05T06:00:00.000Z'
    );
  });

  it('carries what is left into the next morning', () => {
    // 16:00 local: two hours today, one from 09:00 on Wednesday.
    expect(deadline('2027-01-05T09:00:00.000Z')).toBe(
      '2027-01-06T03:00:00.000Z'
    );
  });

  it('starts at opening time when the proof arrives before it', () => {
    expect(deadline('2027-01-05T00:00:00.000Z')).toBe(
      '2027-01-05T05:00:00.000Z'
    );
  });

  it('waits out a weekend and a holiday', () => {
    // Friday 17:00 local: one hour, then Monday from 09:00.
    expect(deadline('2027-01-08T10:00:00.000Z')).toBe(
      '2027-01-11T04:00:00.000Z'
    );
    expect(
      deadline('2027-01-08T10:00:00.000Z', {
        holidaysJson: ['2027-01-11'],
      })
    ).toBe('2027-01-12T04:00:00.000Z');
  });

  it('skips a lunch break and does not count overlapping windows twice', () => {
    expect(
      deadline('2027-01-05T04:00:00.000Z', {
        operatingHoursJson: week([
          ['13:00', '18:00'],
          ['09:00', '12:00'],
          ['10:00', '11:30'],
        ]),
      })
    ).toBe('2027-01-05T08:00:00.000Z');
  });

  it('runs across midnight and a clock change', () => {
    const allDay = week([['00:00', '24:00']]);
    expect(
      deadline('2027-03-14T04:00:00.000Z', {
        timezone: 'America/New_York',
        operatingHoursJson: { sat: [['00:00', '24:00']], sun: allDay.mon },
      })
    ).toBe('2027-03-14T07:00:00.000Z');
  });

  it('is the wall clock for an agent who takes orders at any hour', () => {
    expect(
      deadline('2027-01-09T20:00:00.000Z', {
        acceptsOffHours: true,
        operatingHoursJson: {},
      })
    ).toBe('2027-01-09T23:00:00.000Z');
  });

  it.each([
    ['no hours at all', { operatingHoursJson: {} }],
    ['an unknown time zone', { timezone: 'Mars/Olympus' }],
    ['unreadable hours', { operatingHoursJson: 'always' }],
  ])('never leaves a proof without a deadline (%s)', (_name, agent) => {
    expect(deadline('2027-01-05T03:00:00.000Z', agent)).toBe(
      '2027-01-05T06:00:00.000Z'
    );
  });
});
