import { isDisposableEmail } from './disposable-email';

describe('isDisposableEmail', () => {
  it.each([
    'someone@mailinator.com',
    'someone@MAILINATOR.COM',
    'someone@guerrillamail.com',
    'a.b+tag@10minutemail.com',
    'x@yopmail.com',
    'x@temp-mail.org',
  ])('refuses %s', (email) => {
    expect(isDisposableEmail(email)).toBe(true);
  });

  it('refuses a subdomain of a listed domain, and a trailing dot', () => {
    expect(isDisposableEmail('x@box.mailinator.com')).toBe(true);
    expect(isDisposableEmail('x@a.b.guerrillamail.net')).toBe(true);
    expect(isDisposableEmail('x@mailinator.com.')).toBe(true);
  });

  it.each([
    'someone@gmail.com',
    'someone@outlook.com',
    'someone@yahoo.co.th',
    'someone@icloud.com',
    'someone@privaterelay.appleid.com',
    'someone@company.co',
    'someone@mailinator.example.org',
    'someone@notmailinator.com',
    'someone@mailinator.com.au',
  ])('lets %s through', (email) => {
    expect(isDisposableEmail(email)).toBe(false);
  });

  it('does not throw on text that is not an address', () => {
    expect(isDisposableEmail('')).toBe(false);
    expect(isDisposableEmail('no-at-sign')).toBe(false);
    expect(isDisposableEmail('@mailinator.com')).toBe(false);
    expect(isDisposableEmail('someone@')).toBe(false);
  });
});
