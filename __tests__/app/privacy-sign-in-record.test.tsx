/**
 * /privacy names what the sign-up and sign-in pages record (order UB-5a), in every language, and
 * promises no retention period.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

jest.mock('@/lib/i18n/server-translator', () => ({
  getServerTranslator: async () => (key: string, fallback?: string) =>
    fallback ?? key,
}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerReviewsEnabled: async () => false,
}));
jest.mock('@/components/consent/cookie-settings-trigger', () => ({
  CookieSettingsTrigger: () => null,
}));
jest.mock('@/components/legal/business-contact', () => ({
  BusinessContact: () => null,
}));

import PrivacyPage from '@/app/(marketing)/privacy/page';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n/languages';

const BODY =
  'To protect accounts and the service, our sign-up and sign-in pages may set a cookie that identifies your browser, and your browser may send us a one-way digest of your time zone, browser language, screen size, pixel ratio and colour depth, processor count, approximate memory, platform, touch support and graphics card name. When you then sign up or sign in, we link to your account one-way digests of that cookie identifier, of that device digest, of your browser’s user-agent string and of your IP address, together with your operating system family, your browser family and the dates of use. We use these records only for security and to prevent abuse, on the basis of our legitimate interest in keeping the service safe. They are kept even if the account is later closed.';
const COOKIE_TITLE =
  'Sign-up and sign-in security cookies (dt_did, 400 days from your last visit to those pages; dt_fp, 30 minutes):';
const COOKIE_BODY =
  'dt_did identifies this browser. dt_fp holds the device digest for a short time, so that it is still there after a social sign-in. Both are used only for security and to prevent abuse, never for advertising, and are not sent to Meta.';

const KEYS = [
  'privacy.signin_record_body',
  'privacy.necessary_signin_title',
  'privacy.necessary_signin_body',
];

const dictionary = (code: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'lib/i18n/dictionaries', `${code}.json`),
      'utf8'
    )
  ) as Record<string, string>;

describe('privacy: the sign-up and sign-in record', () => {
  it('says what is recorded, why, and that closing the account keeps it', async () => {
    render(await PrivacyPage());

    expect(screen.getByText(BODY)).toBeInTheDocument();
  });

  it('lists both cookies with their lifetimes under necessary cookies', async () => {
    render(await PrivacyPage());

    expect(screen.getByText(COOKIE_TITLE)).toBeInTheDocument();
    expect(screen.getByText(COOKIE_BODY)).toBeInTheDocument();
  });

  it('has the text in every language, naming the cookies and lifetimes', () => {
    for (const { code } of SUPPORTED_LANGUAGES) {
      const texts = dictionary(code);
      for (const key of KEYS) {
        expect({ code, key, text: texts[key] ?? '' }).not.toMatchObject({
          text: '',
        });
      }
      const title = texts['privacy.necessary_signin_title']!;
      for (const word of ['dt_did', 'dt_fp', '400', '30']) {
        expect({ code, word, found: title.includes(word) }).toMatchObject({
          found: true,
        });
      }
      const body = texts['privacy.necessary_signin_body']!;
      expect({ code, meta: body.includes('Meta') }).toMatchObject({
        meta: true,
      });
    }
  });

  it('keeps the English dictionaries equal to the page', () => {
    for (const code of ['en-GB', 'en-US']) {
      const texts = dictionary(code);
      expect(texts['privacy.signin_record_body']).toBe(BODY);
      expect(texts['privacy.necessary_signin_title']).toBe(COOKIE_TITLE);
      expect(texts['privacy.necessary_signin_body']).toBe(COOKIE_BODY);
    }
  });
});
