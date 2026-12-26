/**
 * @jest-environment node
 */

/**
 * What a review comment and a reseller reply may contain, and how the author's name is shown.
 */

import {
  REVIEW_MAX_LENGTH,
  cleanReviewText,
  hasContactDetails,
  maskDisplayName,
} from '@/lib/reseller/review-text';

describe('cleanReviewText', () => {
  it('limits a comment to 500 characters', () => {
    expect(REVIEW_MAX_LENGTH).toBe(500);
  });

  it.each([
    ['  Fast service  ', 'Fast service'],
    ['a\u202Eb\u2066c\u2069\u200Bd\uFEFF', 'abcd'],
    ['one\u0007two', 'onetwo'],
    ['one\ttwo', 'one two'],
    ['one\r\n\r\n\r\n\r\ntwo', 'one\n\ntwo'],
    ['Cafe\u0301', 'Caf\u00E9'],
    // joiners stay: emoji and several scripts need them
    ['👨\u200D👩', '👨\u200D👩'],
  ])('cleans %j', (raw, clean) => {
    expect(cleanReviewText(raw)).toBe(clean);
  });

  it.each(['', '   ', '\u200B\u202E\n\n'])('is null when %j is left', (raw) => {
    expect(cleanReviewText(raw)).toBeNull();
  });
});

describe('hasContactDetails', () => {
  it.each([
    'add me on LINE: davin88',
    'ทักมา ไลน์ไอดี : gold.th',
    '0812345678',
    '02-123-4567',
    '๐๘๑๒๓๔๕๖๗๘',
    '+84 912 345 678',
    'me@example.com',
    'http://x.co',
    'www.shop.io',
    't.me/seller',
    'goldshop.com',
    '@gold_seller',
    'ｗｗｗ．ｓｈｏｐ．ｃｏｍ',
    'WhatsApp = tony.gold',
    'telegram id tonygold',
  ])('holds %j', (text) => {
    expect(hasContactDetails(text)).toBe(true);
  });

  it.each([
    'Fast and friendly, active the same day',
    'ใช้ LINE คุยง่ายมาก',
    'paid 1,500 baht on 25/12/2026',
    '10/10',
    'PRO 30 days',
    'I paid online: the code worked',
    'LINE ideas are good',
    'e.g. the next morning',
  ])('does not hold %j', (text) => {
    expect(hasContactDetails(text)).toBe(false);
  });
});

describe('maskDisplayName', () => {
  it.each([
    ['Somchai Jaidee', 'S***'],
    ['  anna  ', 'a***'],
    ['สมชาย', 'ส***'],
    ['👨\u200D👩 Family', '👨\u200D👩***'],
  ])('masks %j as %j', (name, masked) => {
    expect(maskDisplayName(name)).toBe(masked);
  });

  it('keeps the consonant after a Thai or Lao leading vowel', () => {
    expect(maskDisplayName('เกียรติ')).toMatch(/^เก.*\*\*\*$/u);
    expect(maskDisplayName('ແກ້ວ')).toMatch(/^ແກ.*\*\*\*$/u);
  });

  it.each(['  ', 'a@b.com', '0812345678', 'Tom ๐๘๑๒', '', null])(
    'gives no name for %j',
    (name) => {
      expect(maskDisplayName(name)).toBeNull();
    }
  );
});
