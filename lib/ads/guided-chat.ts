/**
 * The guided chat of `/terminal-ads` (plan TA-P4, §5.6, decision D3, "Now: guide").
 *
 * Pure and offline: it resolves a chip or a typed question to one of six curated answers or to the
 * fallback, from keyword lists. No network, no model, no market data: the answers are dictionary text
 * (`terminalAds.guide.*`, 20 languages) and say nothing about price direction or position sizing
 * (Q13). The page shows them through `components/ads/guided-chat-panel.tsx`.
 *
 * Keyword lists: English lives here (a visitor types English on any page); each dictionary adds the
 * words of its own language under `terminalAds.guide.keywords.<topic>` as `a|b|c`. The `blocked` list
 * holds the words of a market question (buy, sell, signal, forecast, stop loss, position size ...):
 * one of them anywhere in the text sends the question to the fallback, whatever else it names.
 *
 * @module lib/ads/guided-chat
 */

/** The six curated answers. */
export const GUIDE_TOPICS = [
  'workspace',
  'channel',
  'plans',
  'trial',
  'languages',
  'signup',
] as const;
export type GuideTopic = (typeof GUIDE_TOPICS)[number];

/** What a question resolves to. */
export type GuideIntent = GuideTopic | 'fallback';

/** The four suggested-question chips, in display order. */
export const GUIDE_CHIP_TOPICS: readonly GuideTopic[] = [
  'workspace',
  'channel',
  'plans',
  'trial',
];

/** The typing indicator shows this long before the welcome or an answer starts to type (plan §5.6). */
export const GUIDE_TYPING_INDICATOR_MS = 800;
/** The welcome types at about this speed (plan §5.6). */
export const GUIDE_TYPING_CHARS_PER_SECOND = 35;
/** An answer streams in at about this speed (TA-P7). */
export const GUIDE_REPLY_CHARS_PER_SECOND = 72;
/** The warning balloon follows the first answer and every this many answers after it (TA-P7). */
export const GUIDE_WARNING_EVERY = 3;

/** Does the warning balloon follow answer number `replyNumber` (1-based)? 1, 4, 7, ... */
export const warningFollowsReply = (replyNumber: number): boolean =>
  replyNumber >= 1 && (replyNumber - 1) % GUIDE_WARNING_EVERY === 0;

type KeywordGroup = GuideTopic | 'blocked';

const PREFIX = 'terminalAds.guide';

export const WELCOME_KEY = `${PREFIX}.welcome`;
export const TYPING_KEY = `${PREFIX}.typing`;
export const FALLBACK_KEY = `${PREFIX}.fallback`;
export const CTA_KEY = `${PREFIX}.cta`;
export const TITLE_KEY = `${PREFIX}.title`;
export const REGION_LABEL_KEY = `${PREFIX}.region_label`;
export const CHIPS_LABEL_KEY = `${PREFIX}.chips_label`;
export const INPUT_LABEL_KEY = `${PREFIX}.input_label`;
export const INPUT_PLACEHOLDER_KEY = `${PREFIX}.input_placeholder`;
export const SEND_KEY = `${PREFIX}.send`;
export const YOU_KEY = `${PREFIX}.you`;
/** `WARNING: {disclaimer}`; the disclaimer is the AI chat's `chat.disclaimer.text`. */
export const WARNING_KEY = `${PREFIX}.warning`;

export const chipKey = (topic: GuideTopic): string => `${PREFIX}.chip.${topic}`;
export const answerKey = (topic: GuideTopic): string =>
  `${PREFIX}.answer.${topic}`;
export const keywordsKey = (group: KeywordGroup): string =>
  `${PREFIX}.keywords.${group}`;

const KEYWORD_GROUPS: readonly KeywordGroup[] = [...GUIDE_TOPICS, 'blocked'];

/** Every `terminalAds.guide.*` key the guided chat reads (the 20 dictionaries must carry each one). */
export const GUIDE_DICTIONARY_KEYS: readonly string[] = [
  WELCOME_KEY,
  TYPING_KEY,
  FALLBACK_KEY,
  CTA_KEY,
  TITLE_KEY,
  REGION_LABEL_KEY,
  CHIPS_LABEL_KEY,
  INPUT_LABEL_KEY,
  INPUT_PLACEHOLDER_KEY,
  SEND_KEY,
  YOU_KEY,
  WARNING_KEY,
  ...GUIDE_CHIP_TOPICS.map(chipKey),
  ...GUIDE_TOPICS.map(answerKey),
  ...KEYWORD_GROUPS.map(keywordsKey),
];

export type GuideKeywords = Readonly<Record<KeywordGroup, readonly string[]>>;

/** English keywords (lowercase, no accents). Whole phrases count for more than single words. */
export const ENGLISH_GUIDE_KEYWORDS: GuideKeywords = {
  workspace: [
    'workspace',
    'work space',
    'this page',
    'this site',
    'this screen',
    'this terminal',
    'dashboard',
    'what is this',
    'what does this',
    'chart',
    'charts',
    'candle',
    'candlestick',
    'xauusd',
    'm15',
    'drawing',
    'drawings',
    'economic event',
    'events',
    'news',
    'countdown',
    'statistics',
    'containment',
    'features',
    'tools',
    'show',
    'shows',
  ],
  channel: [
    'channel',
    'channels',
    'm5',
    'edt',
    'equal distance',
    'equal-distance',
    'overlay',
    'band',
    'upper line',
    'middle line',
    'lower line',
    'lines',
    'line',
  ],
  plans: [
    'plan',
    'plans',
    'free',
    'pro',
    'pricing',
    'cost',
    'how much',
    'upgrade',
    'subscription',
    'subscribe',
    'alert',
    'alerts',
    'tier',
    'difference',
    'compare',
    'comparison',
    'time limit',
    'multi-timeframe',
    'multi timeframe',
    'premium',
  ],
  trial: [
    'trial',
    'free trial',
    '7-day',
    '7 day',
    'seven day',
    'card',
    'credit card',
    'cancel',
    'cancellation',
    'charged',
    'charge',
    'billing',
    'refund',
    'payment',
  ],
  languages: [
    'language',
    'languages',
    'english',
    'thai',
    'arabic',
    'chinese',
    'japanese',
    'korean',
    'vietnamese',
    'indonesian',
    'malay',
    'spanish',
    'german',
    'french',
    'portuguese',
    'italian',
    'turkish',
    'hindi',
    'urdu',
    'translate',
    'translation',
    'locali',
    'timezone',
    'time zone',
    'country',
    'countries',
  ],
  signup: [
    'sign up',
    'signup',
    'sign in',
    'sign-in',
    'register',
    'registration',
    'account',
    'log in',
    'login',
    'join',
    'get started',
    'google',
    'email',
    'after the preview',
    'preview ends',
    'preview end',
    'how do i start',
  ],
  blocked: [
    'should i buy',
    'should i sell',
    'buy signal',
    'sell signal',
    'signal',
    'forecast',
    'predict',
    'will gold',
    'will xauusd',
    'go up',
    'go down',
    'price target',
    'target price',
    'stop loss',
    'take profit',
    'position size',
    'lot size',
    'entry point',
    'best entry',
    'when to buy',
    'when to sell',
    'trade idea',
  ],
};

/** Priority when two topics score the same: the more specific question first. */
const TIE_ORDER: readonly GuideTopic[] = [
  'signup',
  'trial',
  'plans',
  'channel',
  'languages',
  'workspace',
];

/** Lowercase, full-width to ASCII, accents removed: the same treatment for the text and the keywords. */
export function normalizeGuideText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** `a | b || c` -> `['a', 'b', 'c']`. */
export function parseKeywordList(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  return raw
    .split('|')
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

/**
 * The keyword lists for one page: English plus the dictionary's own words. `lookup` returns a
 * dictionary value; a value equal to its key is a missing translation and is ignored.
 */
export function buildGuideKeywords(
  lookup: (key: string) => string | undefined
): GuideKeywords {
  const out = {} as Record<KeywordGroup, string[]>;
  for (const group of KEYWORD_GROUPS) {
    const key = keywordsKey(group);
    const raw = lookup(key);
    const local = raw === key ? [] : parseKeywordList(raw);
    const all = [...ENGLISH_GUIDE_KEYWORDS[group], ...local]
      .map(normalizeGuideText)
      .filter((word) => word.length > 0);
    out[group] = [...new Set(all)];
  }
  return out;
}

/** A word that starts with a letter of a script written with spaces must start a word in the text. */
const SPACED_SCRIPT_START =
  /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}]/u;
const WORD_CHAR = /[\p{L}\p{N}]/u;

function charBefore(text: string, index: number): string {
  return index === 0
    ? ''
    : (Array.from(text.slice(Math.max(0, index - 2), index)).pop() ?? '');
}

function charAt(text: string, index: number): string {
  return Array.from(text.slice(index, index + 2))[0] ?? '';
}

/** Does `keyword` occur in `text` under the word rules? (Both already normalized.) */
function occurs(text: string, keyword: string): boolean {
  const spaced = SPACED_SCRIPT_START.test(keyword);
  // a short word ("pro", "m5", "edt") must be a whole word; a longer one only has to start a word
  const whole = spaced && Array.from(keyword).length <= 3;
  let from = 0;
  for (;;) {
    const at = text.indexOf(keyword, from);
    if (at === -1) return false;
    if (!spaced) return true;
    const before = charBefore(text, at);
    const after = charAt(text, at + keyword.length);
    const startsWord = before === '' || !WORD_CHAR.test(before);
    const endsWord = after === '' || !WORD_CHAR.test(after);
    if (startsWord && (!whole || endsWord)) return true;
    from = at + 1;
  }
}

/**
 * The curated answer for a question, or `fallback`. A market word sends it to the fallback at once;
 * otherwise the topic whose matched keywords add up to the most characters wins.
 */
export function matchGuideIntent(
  text: string,
  keywords: GuideKeywords
): GuideIntent {
  const normalized = normalizeGuideText(text);
  if (normalized === '') return 'fallback';
  if (keywords.blocked.some((word) => occurs(normalized, word))) {
    return 'fallback';
  }
  let best: GuideIntent = 'fallback';
  let bestScore = 0;
  for (const topic of TIE_ORDER) {
    let score = 0;
    for (const word of keywords[topic]) {
      if (occurs(normalized, word)) score += Array.from(word).length;
    }
    if (score > bestScore) {
      best = topic;
      bestScore = score;
    }
  }
  return best;
}

/** How many characters of a `total`-long text are visible after `elapsedMs` of typing. */
export function revealedCount(
  elapsedMs: number,
  total: number,
  charsPerSecond: number = GUIDE_TYPING_CHARS_PER_SECOND
): number {
  if (elapsedMs <= 0) return 0;
  return Math.min(total, Math.floor((elapsedMs * charsPerSecond) / 1000));
}

/** The text as user-perceived characters (a pair of code units or a base with its marks stays whole). */
export function splitGraphemes(text: string): string[] {
  // `Intl.Segmenter` is in every current browser; the project's TS `lib` does not declare it yet
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        locales?: string | string[],
        options?: { granularity: 'grapheme' }
      ) => { segment(input: string): Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (Segmenter === undefined) return Array.from(text);
  const segmenter = new Segmenter(undefined, { granularity: 'grapheme' });
  return Array.from(segmenter.segment(text), (part) => part.segment);
}
