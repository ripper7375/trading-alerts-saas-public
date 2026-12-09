/**
 * TA-T2: the consent cookie record (`dt_consent`) -- parsing, serialising and the version rule: a
 * record of another policy version asks the visitor again, and anything unreadable means "no choice".
 */
import { describe, expect, it } from '@jest/globals';

import {
  CONSENT_COOKIE_MAX_AGE_SECONDS,
  CONSENT_COOKIE_NAME,
  CONSENT_VERSION,
  VISITOR_TOKEN_COOKIE_NAME,
  VISITOR_TOKEN_MAX_AGE_SECONDS,
  hasCurrentConsentDecision,
  isMarketingConsented,
  isValidVisitorToken,
  parseConsentCookie,
  serializeConsentCookie,
} from '@/lib/consent/consent';

describe('consent constants', () => {
  it('names the cookies, the policy version and the lifetimes of the order', () => {
    expect(CONSENT_COOKIE_NAME).toBe('dt_consent');
    expect(VISITOR_TOKEN_COOKIE_NAME).toBe('dt_vt');
    expect(CONSENT_VERSION).toBe('v1');
    expect(CONSENT_COOKIE_MAX_AGE_SECONDS).toBe(31_536_000); // 365 days
    expect(VISITOR_TOKEN_MAX_AGE_SECONDS).toBe(33_696_000); // 390 days
  });
});

describe('parseConsentCookie / serializeConsentCookie', () => {
  it('round-trips both choices', () => {
    for (const choice of ['accept', 'reject'] as const) {
      const raw = serializeConsentCookie({ version: CONSENT_VERSION, choice });
      expect(raw).toBe(`v1:${choice}`);
      expect(parseConsentCookie(raw)).toEqual({ version: 'v1', choice });
    }
  });

  it('reads a percent-encoded value (a cookie writer may encode the colon)', () => {
    expect(parseConsentCookie('v1%3Aaccept')).toEqual({
      version: 'v1',
      choice: 'accept',
    });
  });

  it.each([
    undefined,
    null,
    '',
    'accept',
    'v1',
    'v1:',
    ':accept',
    'v1:yes',
    'v1:accept:extra',
    'version1:accept',
    '%E0%A4%A',
    'x'.repeat(5000),
  ])('fails safe to "no decision" for %p', (raw) => {
    expect(parseConsentCookie(raw)).toBeNull();
    expect(hasCurrentConsentDecision(raw)).toBe(false);
    expect(isMarketingConsented(raw)).toBe(false);
  });
});

describe('the version rule', () => {
  it('asks again after a version bump: an old record is not a current decision', () => {
    expect(parseConsentCookie('v0:accept')).toEqual({
      version: 'v0',
      choice: 'accept',
    });
    expect(hasCurrentConsentDecision('v0:accept')).toBe(false);
    expect(isMarketingConsented('v0:accept')).toBe(false);
  });

  it('allows marketing only for an accept of the current version', () => {
    expect(isMarketingConsented('v1:accept')).toBe(true);
    expect(isMarketingConsented('v1:reject')).toBe(false);
    expect(hasCurrentConsentDecision('v1:reject')).toBe(true);
    expect(isMarketingConsented({ version: 'v1', choice: 'accept' })).toBe(
      true
    );
    expect(hasCurrentConsentDecision(null)).toBe(false);
  });
});

describe('isValidVisitorToken', () => {
  it('keeps a token of 16 to 128 safe characters and nothing else', () => {
    expect(isValidVisitorToken('3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44')).toBe(
      true
    );
    expect(isValidVisitorToken('a'.repeat(16))).toBe(true);
    expect(isValidVisitorToken('a'.repeat(128))).toBe(true);
    expect(isValidVisitorToken('a'.repeat(15))).toBe(false);
    expect(isValidVisitorToken('a'.repeat(129))).toBe(false);
    expect(isValidVisitorToken('has spaces in the token value')).toBe(false);
    expect(isValidVisitorToken('semi;colon;aaaaaaaaaaaa')).toBe(false);
    expect(isValidVisitorToken(undefined)).toBe(false);
  });
});
