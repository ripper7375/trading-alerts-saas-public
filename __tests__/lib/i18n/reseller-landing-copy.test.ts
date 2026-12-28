/**
 * @jest-environment node
 *
 * The public `/reseller` page (PR #614) is aligned with the shipped Reseller Program (M6a-M6d).
 * These checks run on the real dictionaries, in all 20 locales, because the page itself is tested
 * with an identity translator:
 *  - M-01/M-02: no bonus rate, dollar figure or example payout is advertised, and no percentage
 *    but the gross-margin range on the hero (Davin, 2026-12-28); commercial terms are pointed at
 *    Schedule A.
 *  - M-03: the payment rails are USDT/TRC-20, Wise and Skrill (never Wise only), the daily
 *    09:00 -> 10:00 ICT cutoff and the code top-up stacking are stated.
 */
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.join(process.cwd(), 'lib', 'i18n', 'dictionaries');
const PREFIX = 'reseller.landing.';

/** The one percentage the page advertises: Davin put it on the hero's margin sign. */
const MARGIN_RANGE = 'hero_step_margin_range';

const dictionaries = fs
  .readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({
    locale: name.replace(/\.json$/, ''),
    entries: JSON.parse(
      fs.readFileSync(path.join(DIR, name), 'utf8')
    ) as Record<string, string>,
  }));

function landing(entries: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entries)
      .filter(([key]) => key.startsWith(PREFIX))
      .map(([key, value]) => [key.slice(PREFIX.length), value])
  );
}

describe('reseller.landing.* copy (all locales)', () => {
  it('covers the 20 dictionaries', () => {
    expect(dictionaries).toHaveLength(20);
  });

  // The agreement pays by Skrill with no approval condition (owner's decision, 2026-12-24).
  it.each(dictionaries.filter((d) => d.locale.startsWith('en')))(
    '$locale puts no approval condition on Skrill, as the agreement has none',
    ({ entries }) => {
      const copy = landing(entries);
      for (const key of ['step5_text', 'payout']) {
        expect(copy[key]).not.toMatch(/approv/i);
      }
    }
  );

  describe.each(dictionaries)('$locale', ({ entries }) => {
    const copy = landing(entries);

    it('advertises no percentage but the margin range, and no rate or payout figure', () => {
      expect(copy['example']).toBeUndefined();
      for (const [key, value] of Object.entries(copy)) {
        expect({ key, hasPercent: /\d\s*%|%\s*\d/.test(value) }).toEqual({
          key,
          hasPercent: key === MARGIN_RANGE,
        });
        expect({
          key,
          hasMoney: /\$\s*\d|\{(min|low|high)\}/.test(value),
        }).toEqual({
          key,
          hasMoney: false,
        });
        expect({
          key,
          hasRate: /18\.75|37\.50|0\.75|1\.50/.test(value),
        }).toEqual({
          key,
          hasRate: false,
        });
      }
    });

    it('keeps the accent slot in the hero sentences', () => {
      for (const key of [
        'hero_subtitle',
        'hero_step_margin',
        'hero_step_bonus',
      ]) {
        expect(copy[key]).toContain('{highlight}');
      }
      expect(copy[MARGIN_RANGE]).toMatch(/40/);
      expect(copy[MARGIN_RANGE]).toMatch(/60/);
    });

    it('names USDT (TRC-20), Wise and Skrill, not Wise alone, for payment and bonus', () => {
      for (const key of ['step5_text', 'payout']) {
        expect(copy[key]).toContain('USDT');
        expect(copy[key]).toContain('TRC-20');
        expect(copy[key]).toContain('Wise');
        expect(copy[key]).toContain('Skrill');
      }
    });

    it('states the 09:00 ICT cutoff and the 10:00 ICT activation', () => {
      const text = copy['step6_text'] ?? '';
      for (const needle of ['09:00', '02:00', '10:00', '03:00', 'ICT']) {
        expect(text).toContain(needle);
      }
    });

    it('explains top-up stacking with its placeholders', () => {
      for (const name of ['current', 'added', 'total', 'max']) {
        expect(copy['topup_text']).toContain(`{${name}}`);
      }
    });

    it('keeps the email placeholder and has the new button and notice keys', () => {
      expect(copy['apply_email']).toContain('{email}');
      for (const key of [
        'apply',
        'verify',
        'redeem',
        'unavailable_title',
        'unavailable_text',
        'topup_title',
      ]) {
        expect(typeof copy[key]).toBe('string');
        expect(copy[key]?.length).toBeGreaterThan(3);
      }
    });
  });

  it('points commercial terms at Schedule A and states no figure in English', () => {
    const en = landing(
      dictionaries.find((d) => d.locale === 'en-US')?.entries ?? {}
    );
    expect(en['terms_note']).toContain('Schedule A');
    expect(en['margin_value']).not.toMatch(/\d/);
    expect(en['bonus_value']).toMatch(/maximum/i);
  });
});
