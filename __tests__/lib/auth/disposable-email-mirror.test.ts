/**
 * The web app's copy of the disposable-address list must not drift from the one
 * registration uses (`operation-service`).
 */
import { readFileSync } from 'fs';
import path from 'path';

import { isDisposableEmail } from '@/lib/auth/disposable-email';

const ROOT = path.resolve(__dirname, '../../..');

/**
 * The list and the check: everything after each file's own header. Line endings
 * are the checkout's business (CRLF on Windows until a tool rewrites a file).
 */
function listAndCheck(file: string): string {
  const source = readFileSync(path.join(ROOT, file), 'utf8').replace(
    /\r\n/g,
    '\n'
  );
  const start = source.indexOf('const DISPOSABLE_DOMAINS');
  expect(start).toBeGreaterThan(-1);
  return source.slice(start);
}

describe('lib/auth/disposable-email', () => {
  it('is the same list and check as registration uses', () => {
    expect(listAndCheck('lib/auth/disposable-email.ts')).toBe(
      listAndCheck('operation-service/src/auth/disposable-email.ts')
    );
  });

  it.each([
    'a@mailinator.com',
    'a@x.y.mailinator.com',
    'A@YOPMAIL.COM',
    'a@yopmail.com.',
  ])('refuses %s', (email) => {
    expect(isDisposableEmail(email)).toBe(true);
  });

  it.each([
    'a@gmail.com',
    'a@privaterelay.appleid.com',
    'mailinator.com@gmail.com',
    'not-an-address',
  ])('allows %s', (email) => {
    expect(isDisposableEmail(email)).toBe(false);
  });
});
