/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const DIR = path.join(process.cwd(), 'lib/i18n/dictionaries');
const files = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();

const KEYS: Record<string, string[]> = {
  'usage.pro_time.title': [],
  'usage.pro_time.note': [],
  'usage.pro_time.access_until': ['time'],
  'usage.pro_time.ended': [],
  'usage.pro_time.switching': [],
  'usage.pro_time.added': ['amount'],
  'usage.pro_time.date_changed': [],
  'usage.pro_time.stale': [],
  'usage.pro_time.aria_label': ['duration'],
  'usage.pro_time.history_title': [],
  'usage.pro_time.history_amount': ['amount'],
  'usage.pro_time.history_code': ['last4'],
  'usage.pro_time.history_empty': [],
  'usage.pro_time.history_note': [],
};

const load = (file: string): Record<string, unknown> =>
  JSON.parse(
    fs.readFileSync(path.join(DIR, file), 'utf8').replace(/^\uFEFF/, '')
  );

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

it('there are 20 dictionaries', () => {
  expect(files).toHaveLength(20);
});

it.each(files)(
  '%s has every pro_time key with the same {placeholders}',
  (file) => {
    const dict = load(file);
    for (const [key, expected] of Object.entries(KEYS)) {
      const value = dict[key];
      expect(typeof value).toBe('string');
      expect((value as string).trim()).not.toBe('');
      expect(placeholders(value as string)).toEqual([...expected].sort());
    }
  }
);

const english = load('en-GB.json');
it.each(files.filter((f) => f !== 'en-GB.json' && f !== 'en-US.json'))(
  '%s translates every pro_time key',
  (file) => {
    const dict = load(file);
    for (const key of Object.keys(KEYS)) {
      expect(dict[key]).not.toBe(english[key]);
    }
  }
);

it('en-US and en-GB carry the same English text', () => {
  const us = load('en-US.json');
  for (const key of Object.keys(KEYS)) {
    expect(us[key]).toBe(english[key]);
  }
});

const HISTORY_NOTE = 'usage.pro_time.history_note';

it('the history note is about any code, because a free sample has no reseller', () => {
  expect(english[HISTORY_NOTE]).toBe(
    'Each row is a code you redeemed. Its days were added to your PRO end date.'
  );
  const reseller =
    /reseller|revendedor|revendeur|rivenditore|pengedar|bayi|đại lý|موزّع|ری سیلر|रीसेलर|รีเซลเลอร์|リセラー|리셀러|经销商|經銷商/i;
  for (const file of files) {
    expect([file, reseller.test(String(load(file)[HISTORY_NOTE]))]).toEqual([
      file,
      false,
    ]);
  }
});
