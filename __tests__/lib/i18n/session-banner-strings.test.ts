/**
 * @jest-environment node
 */
/**
 * The four labels of the market session banner (/terminal and /free) are translated in every
 * non-English dictionary. compulsory-translation-coverage.test.ts cannot see them: it takes an
 * English text without three lower-case letters in a row for a ticker or a brand name, so these
 * all-capital labels passed while 11 languages still showed English (2026-11-30).
 */
import fs from 'fs';
import path from 'path';

const DICTIONARY_DIR = path.join(process.cwd(), 'lib/i18n/dictionaries');

const KEYS = [
  'SESSION CLOSES IN',
  'NEXT SESSION OPENS IN',
  'MARKET REOPENS IN',
  'UPCOMING HIGH IMPACT',
];

function load(file: string): Record<string, string> {
  return JSON.parse(
    fs.readFileSync(path.join(DICTIONARY_DIR, file), 'utf8')
  ) as Record<string, string>;
}

const translatedFiles = fs
  .readdirSync(DICTIONARY_DIR)
  .filter((file) => file.endsWith('.json') && !file.startsWith('en-'))
  .sort();

describe('market session banner labels', () => {
  it('finds the 17 non-English dictionaries', () => {
    expect(translatedFiles).toHaveLength(17);
  });

  it.each(KEYS)('"%s" is translated in all of them', (key) => {
    const english = load('en-GB.json')[key];
    const untranslated = translatedFiles.filter((file) => {
      const value = load(file)[key];
      return !value?.trim() || value === english;
    });

    expect(untranslated).toEqual([]);
  });
});
