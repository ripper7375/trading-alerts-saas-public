import { describe, expect, it } from '@jest/globals';

import {
  ENGLISH_GUIDE_KEYWORDS,
  GUIDE_CHIP_TOPICS,
  GUIDE_DICTIONARY_KEYS,
  GUIDE_TYPING_CHARS_PER_SECOND,
  answerKey,
  buildGuideKeywords,
  chipKey,
  keywordsKey,
  matchGuideIntent,
  parseKeywordList,
  revealedCount,
  splitGraphemes,
  type GuideKeywords,
} from '@/lib/ads/guided-chat';

/**
 * TA-P4: the pure part of the guided chat. The matcher resolves a typed question to one of the six
 * curated answers or to the fallback, from keyword lists (English in code, localized ones from the
 * dictionaries). It never reads the network, a model or the market.
 */

const en: GuideKeywords = buildGuideKeywords(() => undefined);

describe('chips and keys', () => {
  it('offers the four approved chips in order', () => {
    expect(GUIDE_CHIP_TOPICS).toEqual([
      'workspace',
      'channel',
      'plans',
      'trial',
    ]);
  });

  it('keeps every key under terminalAds.guide.*', () => {
    expect(answerKey('trial')).toBe('terminalAds.guide.answer.trial');
    expect(chipKey('plans')).toBe('terminalAds.guide.chip.plans');
    expect(keywordsKey('signup')).toBe('terminalAds.guide.keywords.signup');
    expect(GUIDE_DICTIONARY_KEYS.length).toBeGreaterThan(20);
    for (const key of GUIDE_DICTIONARY_KEYS) {
      expect(key.startsWith('terminalAds.guide.')).toBe(true);
    }
    expect(new Set(GUIDE_DICTIONARY_KEYS).size).toBe(
      GUIDE_DICTIONARY_KEYS.length
    );
  });

  it('types at about 35 characters per second', () => {
    expect(GUIDE_TYPING_CHARS_PER_SECOND).toBe(35);
    expect(revealedCount(0, 100)).toBe(0);
    expect(revealedCount(1000, 100)).toBe(35);
    expect(revealedCount(2000, 100)).toBe(70);
    expect(revealedCount(60_000, 100)).toBe(100);
  });
});

describe('matchGuideIntent (English)', () => {
  it.each([
    ['What does this workspace show?', 'workspace'],
    ['what are the charts for', 'workspace'],
    ['What do the M5 channel lines mean?', 'channel'],
    ['what is the EDT overlay', 'channel'],
    ['Free vs PRO plan', 'plans'],
    ['what is the difference between free and pro', 'plans'],
    ['how many alerts do I get', 'plans'],
    ['How does the 7-day trial work?', 'trial'],
    ['Do I need a card for the free trial?', 'trial'],
    ['can I cancel before I am charged', 'trial'],
    ['Which languages do you support?', 'languages'],
    ['is there a Thai version', 'languages'],
    ['How do I sign up?', 'signup'],
    ['I want to create an account', 'signup'],
  ])('%s -> %s', (question, topic) => {
    expect(matchGuideIntent(question, en)).toBe(topic);
  });

  it('prefers the longer phrase: "free trial" is the trial, not the plans', () => {
    expect(matchGuideIntent('tell me about the free trial', en)).toBe('trial');
  });

  it('ignores case, accents and surrounding spaces', () => {
    expect(matchGuideIntent('   WHICH LANGUAGES?  ', en)).toBe('languages');
    expect(matchGuideIntent('Whích lánguages', en)).toBe('languages');
  });

  it.each([
    'Will gold go up today?',
    'Should I buy XAUUSD now?',
    'Give me a signal',
    'where should I put my stop loss',
    'what is the best position size',
    'predict the next candle',
    '',
    '   ',
    'tell me a joke',
    'asdf qwer',
  ])('falls back for "%s"', (question) => {
    expect(matchGuideIntent(question, en)).toBe('fallback');
  });

  it('never answers a market question, even when it also names a topic', () => {
    expect(matchGuideIntent('should I buy gold on the free plan?', en)).toBe(
      'fallback'
    );
    expect(matchGuideIntent('does the channel give a buy signal', en)).toBe(
      'fallback'
    );
  });

  it('does not match inside another word (word-start rule for Latin words)', () => {
    expect(matchGuideIntent('an explanation please', en)).toBe('fallback');
    expect(matchGuideIntent('what about profit', en)).toBe('fallback');
  });

  it('does not treat the gold price as a plans question', () => {
    expect(matchGuideIntent('what is the gold price', en)).toBe('fallback');
  });
});

describe('matchGuideIntent (localized keywords)', () => {
  it('adds the keywords of the dictionary to the English ones', () => {
    const th = buildGuideKeywords((key) =>
      key === keywordsKey('trial') ? 'ทดลองใช้ฟรี|บัตร' : undefined
    );
    expect(matchGuideIntent('ทดลองใช้ฟรี 7 วันทำงานอย่างไร', th)).toBe('trial');
    // English still works for a visitor on a Thai page
    expect(matchGuideIntent('how does the trial work', th)).toBe('trial');
  });

  it('matches scripts without spaces by substring (Thai, Japanese, Chinese)', () => {
    const ja = buildGuideKeywords((key) =>
      key === keywordsKey('plans') ? '無料|料金プラン' : undefined
    );
    expect(matchGuideIntent('無料とPROの違いは？', ja)).toBe('plans');
  });

  it('lets a localized "blocked" word force the fallback', () => {
    const es = buildGuideKeywords((key) => {
      if (key === keywordsKey('blocked')) return 'comprar oro|señal';
      if (key === keywordsKey('plans')) return 'plan gratis';
      return undefined;
    });
    expect(matchGuideIntent('el plan gratis', es)).toBe('plans');
    expect(matchGuideIntent('el plan gratis, ¿debo comprar oro?', es)).toBe(
      'fallback'
    );
  });

  it('ignores a dictionary value that is just the key (missing translation)', () => {
    const missing = buildGuideKeywords((key) => key);
    expect(matchGuideIntent('tell me a joke', missing)).toBe('fallback');
    expect(matchGuideIntent('free trial', missing)).toBe('trial');
  });
});

describe('parseKeywordList', () => {
  it('splits on |, trims and drops empties', () => {
    expect(parseKeywordList(' a | b ||  c ')).toEqual(['a', 'b', 'c']);
    expect(parseKeywordList(undefined)).toEqual([]);
    expect(parseKeywordList('')).toEqual([]);
  });
});

describe('English keyword baseline', () => {
  it('has a list for each topic and for the blocked words', () => {
    for (const topic of [
      'workspace',
      'channel',
      'plans',
      'trial',
      'languages',
      'signup',
      'blocked',
    ] as const) {
      expect(ENGLISH_GUIDE_KEYWORDS[topic].length).toBeGreaterThan(3);
    }
  });
});

describe('splitGraphemes', () => {
  it('keeps surrogate pairs and combined marks together', () => {
    expect(splitGraphemes('ab')).toEqual(['a', 'b']);
    expect(splitGraphemes('😀a').length).toBe(2);
    expect(splitGraphemes('éx')).toEqual(['é', 'x']);
  });

  it('joins back to the same text', () => {
    const text = 'สวัสดี, Guest! مرحبا 你好';
    expect(splitGraphemes(text).join('')).toBe(text);
  });
});
