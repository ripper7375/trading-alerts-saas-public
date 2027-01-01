/**
 * What an ordinary account sends (design v1.2 §18.2). No rule may match anything here. Every
 * value is invented: no real person, address or secret.
 */

/** Values of JSON body fields and query parameters. */
export const LEGITIMATE_TEXT: readonly string[] = [
  // Names with apostrophes and hyphens.
  "Sam O'Brien",
  "Zoë D'Angelo-O'Connor",
  "Rock 'n' Roll Capital",
  "It's the trader's choice, isn't it?",
  // Thai, Arabic, Chinese, Japanese, Korean, Hindi, Urdu, Vietnamese.
  'ราคาทองคำวันนี้ทะลุแนวต้านแล้ว แจ้งเตือนที่ 2,400 ด้วยครับ',
  'สมชาย ใจดี',
  'تنبيه عند وصول سعر الذهب إلى 2400 دولار',
  '当金价突破 2400 时提醒我',
  'ドル円が150円を超えたら通知してください',
  '금 가격이 2400을 넘으면 알려주세요',
  'जब सोना 2400 के पार जाए तो बताना',
  'جب سونا 2400 سے اوپر جائے تو بتائیں',
  'Báo cho tôi khi giá vàng vượt 2400',
  // Symbols and trading language.
  'EUR/USD',
  'XAU-USD',
  'BTC-USDT',
  'GBP/JPY;NAS100;US30',
  'price > 2400 and RSI < 30',
  'close >= ema(20) or volume > sma(volume, 50)',
  '(high - low) / 2 + 0.5 * atr',
  'buy if 2400 <= price <= 2410 -- else wait',
  'Long @ 1.0850; SL 1.0800; TP 1.0950',
  'risk 1% / reward 3%; drop the trade if it breaks support',
  'R:R is 1=1, so skip it',
  'Support or resistance = 2350 || 2400',
  'Delete from watchlist once TP1 is hit',
  'Select the pairs you want; update the alerts daily',
  'Insert into your plan: no revenge trading',
  'Order by 5 pips above the high',
  'The European Union select committee meets on Friday',
  'Credit union select 3 new members',
  "I couldn't sleep (maybe 4 hours) before NFP",
  "It's time to sleep(8) and check in the morning",
  'Waiting for delay: news at 19:30',
  '10-2 e2e alert',
  'Test User',
  'My alert -- the important one',
  '-- regards, Sam',
  '2 * 3 = 6 and 10 % 3 = 1',
  "Don't use 1'000'000 as a separator; use spaces",
  // Formulas and code a trader might paste.
  '=IF(A1>2400, "buy", "sell")',
  '=SUM(B2:B10)*1.5',
  '//@version=5\nindicator("My SMA")\nplot(ta.sma(close, 14), color=color.red)',
  'if (Ask > Bid) { OrderSend(Symbol(), OP_BUY, 0.1, Ask, 3); Sleep(1000); }',
  'await new Promise((resolve) => setTimeout(resolve, 500)); // sleep(500)',
  'const level = input.float(2400, "Level"); if close > level => alert("hit")',
  'SELECT symbol, price FROM my_trades WHERE price > 2400 ORDER BY time DESC',
  'How do I drop table rows in my spreadsheet?',
  // E-mail addresses and URLs.
  'trader+gold@example.com',
  "sam.o'brien@example.co.uk",
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s',
  'https://example.com/a/b/c?utm_source=line&utm_medium=social#top',
  'https://t.me/example_channel',
  '/checkout?country=TH&plan=MONTHLY',
  // Markdown and harmless markup.
  '# Plan\n\n**Bold**, *italic*, `code` and [a link](https://example.com).',
  '| id | name | side |\n|----|------|------|\n| 1 | gold | buy |',
  '![chart](../images/chart.png) and [guide](../../docs/guide.md)',
  '> Cut losses early -- let winners run',
  '- cat and mouse; id and name of the pair',
  '```\nrm old-chart.png\n```',
  '<b>bold</b> and <br/> and <a href="https://example.com">site</a>',
  '1 < 2 && 3 > 2; if a<b then sell',
  'Our JavaScript: the good parts. <3 trading>',
  '<a href="javascript:void(0)">menu</a>',
  // Templates that only name a value.
  '{{name}}, your alert on {{symbol}} fired at {{price}}',
  '${symbol} crossed ${level} at ${time}',
  'Price is {{ price }} and change is {{change}}%',
  // Emoji and other oddities.
  '🚀📈 To the moon!!! 🌕',
  '2026-12-31T10:00:00.000Z',
  '#ff0000',
  'HLINE',
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
  'dHJhZGluZyBhbGVydHM=',
  '100% sure; 50%25 off',
  '',
  ' ',
];

/** `user-agent` headers of ordinary browsers, apps and libraries. */
export const LEGITIMATE_USER_AGENTS: readonly string[] = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
  'Mozilla/5.0 (Linux; U; Android 4.4.2; id; SM-G900) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36 Line/14.19.0',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'curl/8.9.1',
  'PostmanRuntime/7.43.0',
  'axios/1.12.0',
  'okhttp/4.12.0',
  'Dart/3.9 (dart:io)',
  'node',
];

/** URL paths of `/api/**` requests, as the proxy sees them. */
export const LEGITIMATE_PATHS: readonly string[] = [
  '/api/alerts',
  '/api/alerts/line',
  '/api/alerts/cm5abc123def456ghi789jkl0',
  '/api/drawings',
  '/api/reseller/videos/cm5abc123/bonus-claim',
  '/api/market-data/channel',
  '/api/auth/token-login',
  '/api/user/profile',
  '/api/invoices/in_1QAbCdEfGhIjKlMn',
  '/api/search/EUR%2FUSD',
  '/api/world-gold/quote/XAU-USD',
];

/** Values of fields that name a file, a folder or a storage key. */
export const LEGITIMATE_FILE_FIELDS: readonly string[] = [
  'chart.png',
  'slip 2026-12-31 (1).jpg',
  'transfer-slips/order-1/0123456789abcdef.png',
  '../chart.png',
  '/dashboard',
  '/charts?symbol=XAUUSD&timeframe=H1',
  'ใบเสร็จ.jpg',
];
