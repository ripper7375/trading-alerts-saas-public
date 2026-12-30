/**
 * @jest-environment node
 */

/** The in-app notices of ending and restoring a sample (order T2b), in every locale. */

import {
  resolveEmailLocale,
  EMAIL_LANGUAGES,
} from '@/lib/email/i18n/languages';
import {
  sampleEndedNotice,
  sampleRestoredNotice,
} from '@/lib/sample-code/end-notices';

const ENDS = new Date('2027-01-03T08:00:00.000Z');
const ENGLISH = resolveEmailLocale({ language: 'en-US' });
const englishEnded = sampleEndedNotice(ENGLISH);
const englishRestored = sampleRestoredNotice(ENGLISH, ENDS);

describe('sample notices', () => {
  it('says the wording of the order in English', () => {
    expect(englishEnded).toEqual({
      title: 'Free PRO sample ended',
      body: 'One free PRO period is available per person, so this additional sample has ended and your account is on the Free plan. If you think this is a mistake, contact support.',
    });
    expect(englishRestored.title).toBe('Free PRO sample restored');
    expect(englishRestored.body).toMatch(
      /^Your free PRO sample is active again until .+\.$/
    );
  });

  it.each(EMAIL_LANGUAGES.filter((language) => !language.startsWith('en')))(
    'is translated for %s, with the date in place',
    (language) => {
      const locale = resolveEmailLocale({ language });
      const ended = sampleEndedNotice(locale);
      const restored = sampleRestoredNotice(locale, ENDS);

      expect(ended.title).not.toBe(englishEnded.title);
      expect(ended.body).not.toBe(englishEnded.body);
      expect(restored.title).not.toBe(englishRestored.title);
      expect(restored.body).not.toBe(englishRestored.body);
      expect(restored.body).not.toContain('{date}');
      expect(restored.body).toMatch(/\d/);
    }
  );
});
