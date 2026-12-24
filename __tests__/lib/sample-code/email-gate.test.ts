/**
 * Which addresses may take a free sample: a sample is one per person, so an
 * address that stands for no lasting mailbox may not.
 */
import { readFileSync } from 'fs';
import path from 'path';

import {
  PLACEHOLDER_EMAIL_DOMAIN,
  isSampleEligibleEmail,
} from '@/lib/sample-code/email-gate';

const ROOT = path.resolve(__dirname, '../../..');

describe('isSampleEligibleEmail', () => {
  it.each(['ab@gmail.com', 'someone@company.co.th'])('allows %s', (email) => {
    expect(isSampleEligibleEmail(email)).toBe(true);
  });

  it.each([
    'twitter_123@twitter.placeholder',
    'x@Anything.PLACEHOLDER',
    'x@mailinator.com',
    'broken',
    '',
  ])('refuses %p', (email) => {
    expect(isSampleEligibleEmail(email)).toBe(false);
  });

  it('knows the address that sign-in invents for an X account without one', () => {
    const source = readFileSync(
      path.join(ROOT, 'lib/auth/auth-options.ts'),
      'utf8'
    );
    expect(source).toContain(`@${PLACEHOLDER_EMAIL_DOMAIN}\``);
  });
});
