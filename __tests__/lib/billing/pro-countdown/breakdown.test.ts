import fs from 'fs';
import path from 'path';
import { breakdown } from '@/lib/billing/pro-countdown/breakdown';

const ms = (iso: string): number => Date.parse(iso);
const zero = { months: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };

it.each([
  [
    '2026-12-21T05:44:18Z',
    '2027-04-08T18:00:00Z',
    { months: 3, days: 18, hours: 12, minutes: 15, seconds: 42 },
  ],
  [
    '2027-01-31T12:00:00Z',
    '2027-03-01T00:00:00Z',
    { months: 1, days: 0, hours: 12, minutes: 0, seconds: 0 },
  ],
  [
    '2027-02-01T00:00:01Z',
    '2027-03-01T00:00:00Z',
    { months: 0, days: 27, hours: 23, minutes: 59, seconds: 59 },
  ],
  [
    '2028-02-29T00:00:00Z',
    '2029-02-28T00:00:00Z',
    { months: 12, days: 0, hours: 0, minutes: 0, seconds: 0 },
  ],
  ['2026-12-21T05:44:18Z', '2026-12-21T05:44:18Z', zero],
  ['2026-12-21T05:44:19Z', '2026-12-21T05:44:18Z', zero],
])('breakdown(%s, %s)', (now, end, expected) => {
  expect(breakdown(ms(now), ms(end))).toEqual(expected);
});

it('rolls seconds over into minutes at a whole minute', () => {
  expect(
    breakdown(ms('2026-12-21T05:44:00Z'), ms('2026-12-21T05:45:00Z'))
  ).toEqual({ ...zero, minutes: 1 });
});

it('uses UTC fields only (no local-time method in the source)', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'lib/billing/pro-countdown/breakdown.ts'),
    'utf8'
  );
  expect(src).not.toMatch(
    /\.(getFullYear|getMonth|getDate|getDay|getHours|getMinutes|getSeconds|setFullYear|setMonth|setDate|setHours)\(|toLocale|Intl\.DateTimeFormat/
  );
});
