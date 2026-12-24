import { describe, expect, it } from '@jest/globals';
import fs from 'fs';
import path from 'path';

import { fillPlanTerms } from '@/lib/billing/plan-terms-text';
import {
  ENGLISH_GUIDE_KEYWORDS,
  GUIDE_CHIP_TOPICS,
  GUIDE_DICTIONARY_KEYS,
  GUIDE_TOPICS,
  WARNING_KEY,
  answerKey,
  buildGuideKeywords,
  chipKey,
  keywordsKey,
  matchGuideIntent,
} from '@/lib/ads/guided-chat';

/**
 * TA-P4 and TA-P7: the 20 dictionaries carry the whole guided chat (`terminalAds.guide.*`), the English source
 * is the copy Davin approved on 2026-12-07, each language's own keyword lists resolve its own chips,
 * and no answer hard-codes a price (`systemconfig-figures-guard`).
 */

const DIR = path.join(process.cwd(), 'lib/i18n/dictionaries');
const CODES = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replace(/\.json$/, ''))
  .sort();
const dictionaries: Record<string, Record<string, string>> = {};
for (const code of CODES) {
  dictionaries[code] = JSON.parse(
    fillPlanTerms(
      fs.readFileSync(path.join(DIR, `${code}.json`), 'utf8').replace(/^﻿/, '')
    )
  ) as Record<string, string>;
}
const NON_ENGLISH = CODES.filter((code) => !code.startsWith('en-'));
const en = dictionaries['en-US'] as Record<string, string>;

describe('terminalAds.guide.* in the dictionaries', () => {
  it('covers the 20 dictionaries', () => {
    expect(CODES).toHaveLength(20);
    expect(NON_ENGLISH).toHaveLength(18);
  });

  it.each(CODES)('%s has every guide key as a non-empty string', (code) => {
    const dictionary = dictionaries[code] as Record<string, string>;
    for (const key of GUIDE_DICTIONARY_KEYS) {
      expect(typeof dictionary[key]).toBe('string');
      expect((dictionary[key] as string).trim()).not.toBe('');
    }
  });

  it.each(NON_ENGLISH)(
    '%s translates the copy (not the English text)',
    (code) => {
      const dictionary = dictionaries[code] as Record<string, string>;
      for (const key of GUIDE_DICTIONARY_KEYS) {
        if (key.includes('.keywords.')) continue;
        expect(dictionary[key]).not.toBe(en[key]);
      }
    }
  );

  it.each(CODES)('%s hard-codes no price and no stray placeholder', (code) => {
    const dictionary = dictionaries[code] as Record<string, string>;
    for (const key of GUIDE_DICTIONARY_KEYS) {
      const value = dictionary[key] as string;
      expect(value).not.toMatch(/[$€£¥]|(?<![A-Z])USD(?![A-Z])/);
      if (key !== WARNING_KEY) expect(value).not.toMatch(/\{[A-Za-z_]+\}/);
    }
  });

  it.each(CODES)('%s: the warning is a prefix plus {disclaimer}', (code) => {
    const value = (dictionaries[code] as Record<string, string>)[
      WARNING_KEY
    ] as string;
    expect(value.match(/\{[A-Za-z_]+\}/g)).toEqual(['{disclaimer}']);
    expect(value.replace('{disclaimer}', '').trim()).not.toBe('');
  });

  it.each(CODES)('%s names the 7-day PRO trial on the fallback', (code) => {
    const dictionary = dictionaries[code] as Record<string, string>;
    for (const key of ['terminalAds.guide.fallback', 'terminalAds.guide.cta']) {
      expect(dictionary[key]).toMatch(/7/);
      expect(dictionary[key]).toMatch(/PRO/);
    }
  });

  it('keeps the answer figures that Davin approved (20 languages since TA-L1, 100 alerts, 7 days)', () => {
    for (const code of CODES) {
      const dictionary = dictionaries[code] as Record<string, string>;
      expect(dictionary[answerKey('languages')]).toMatch(/20/);
      expect(dictionary[answerKey('plans')]).toMatch(/100/);
      expect(dictionary[answerKey('trial')]).toMatch(/7/);
    }
  });
});

describe('the approved English source', () => {
  it('is word for word what Davin approved (2026-12-07; CTA and warning 2026-12-08; plans and fallback 2026-12-08, TA-P9)', () => {
    expect(en['terminalAds.guide.welcome']).toBe(
      "Hello, Guest! I'm DavinTrade AI, your guide to this PRO workspace. Ask me what the charts show, or how the Free and PRO plans work."
    );
    expect(en['terminalAds.guide.typing']).toBe('DavinTrade AI is typing…');
    expect(GUIDE_CHIP_TOPICS.map((topic) => en[chipKey(topic)])).toEqual([
      'What does this workspace show?',
      'What do the M5 channel lines mean?',
      'Free vs PRO plan',
      'How does the 7-day trial work?',
    ]);
    expect(en[answerKey('workspace')]).toBe(
      'This workspace shows XAUUSD on stacked M15 and M5 candlesticks, the M5 Equal-Distance (EDT) channel overlay, drawing tools, high-impact economic event countdowns, and historical containment statistics.'
    );
    expect(en[answerKey('channel')]).toBe(
      'The M5 Equal-Distance (EDT) overlay draws upper, middle, and lower channel lines fitted to recent M5 price structure directly onto the M15 chart so you can inspect both timeframes in one view. It is educational market context only, not trade advice or a signal.'
    );
    expect(en[answerKey('plans')]).toBe(
      'Both Free and PRO show XAUUSD M15 and M5 charts. Free has no time limit and includes 0 alerts. PRO adds the multi-timeframe overlay, charts without the DavinTrade watermark, and up to 100 active price alerts. Live AI Analyst questions are not available yet on either plan.'
    );
    expect(en[answerKey('trial')]).toBe(
      "New PRO subscribers can start with a 7-day free trial from the Pricing page after creating a free account. A payment card is required at checkout; cancel before the 7 days end and you won't be charged."
    );
    expect(en[answerKey('languages')]).toBe(
      'The DavinTrade app supports 20 interface languages — including English, Thai, Arabic, Vietnamese, Indonesian, Malay, Chinese, Japanese, Korean, and major European languages — with localized timezone and date formatting.'
    );
    expect(en[answerKey('signup')]).toBe(
      "When your preview ends — or anytime via the countdown menu — continue to Sign in to create a free account with Google, X, or email. You'll start on the Free plan with no time limit."
    );
    expect(en['terminalAds.guide.fallback']).toBe(
      "Sorry, I can't answer that in preview mode because this preview is not connected to the real market database. Live AI Analyst answers are not available yet. You can start a 7-day PRO trial to use the PRO chart tools."
    );
    expect(en['terminalAds.guide.cta']).toBe('Start 7-day PRO trial');
    expect(en[WARNING_KEY]).toBe('WARNING: {disclaimer}');
    for (const key of GUIDE_DICTIONARY_KEYS) {
      expect(dictionaries['en-GB']?.[key]).toBe(en[key]);
    }
  });

  it('has six answers and four chips', () => {
    expect(GUIDE_TOPICS).toHaveLength(6);
    expect(GUIDE_CHIP_TOPICS).toHaveLength(4);
  });

  it('keeps the English keyword lists of en-US and en-GB equal to the code baseline', () => {
    for (const code of ['en-US', 'en-GB']) {
      const dictionary = dictionaries[code] as Record<string, string>;
      for (const group of [...GUIDE_TOPICS, 'blocked'] as const) {
        expect(dictionary[keywordsKey(group)]).toBe(
          ENGLISH_GUIDE_KEYWORDS[group].join('|')
        );
      }
    }
  });
});

describe('each language resolves its own chips and answers', () => {
  it.each(CODES)('%s: the chip labels reach their own topic', (code) => {
    const dictionary = dictionaries[code] as Record<string, string>;
    const keywords = buildGuideKeywords((key) => dictionary[key]);
    for (const topic of GUIDE_CHIP_TOPICS) {
      expect({
        code,
        topic,
        resolved: matchGuideIntent(
          dictionary[chipKey(topic)] as string,
          keywords
        ),
      }).toEqual({ code, topic, resolved: topic });
    }
  });

  it.each(NON_ENGLISH)('%s: a market question goes to the fallback', (code) => {
    const dictionary = dictionaries[code] as Record<string, string>;
    const keywords = buildGuideKeywords((key) => dictionary[key]);
    const blocked = (dictionary[keywordsKey('blocked')] as string).split('|');
    expect(blocked.length).toBeGreaterThanOrEqual(8);
    // a blocked word next to a topic word still goes to the fallback
    const free = (dictionary[keywordsKey('plans')] as string).split('|')[0];
    expect(matchGuideIntent(`${free} ${blocked[0]}`, keywords)).toBe(
      'fallback'
    );
  });

  it.each(NON_ENGLISH)('%s: the topics have their own keywords', (code) => {
    const dictionary = dictionaries[code] as Record<string, string>;
    for (const topic of GUIDE_TOPICS) {
      const list = (dictionary[keywordsKey(topic)] as string).split('|');
      expect(list.length).toBeGreaterThanOrEqual(5);
    }
  });
});
