/**
 * TA-P10: the dictionaries carry no public marketing claim the product does not support: no live AI or
 * multi-model feature, no chart-pattern detection, no order execution or calculator, no latency or uptime
 * figure, no local payment method.
 */
import { describe, expect, it } from '@jest/globals';
import fs from 'fs';
import path from 'path';

const DIR = path.join(process.cwd(), 'lib/i18n/dictionaries');
const CODES = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replace(/\.json$/, ''))
  .sort();
const read = (code: string): Record<string, string> =>
  JSON.parse(fs.readFileSync(path.join(DIR, `${code}.json`), 'utf8')) as Record<
    string,
    string
  >;

/** Keys whose English made a claim that was removed. */
const REMOVED: string[] = [
  'Your highly sophisticated AI and Maths Models for higher XAUUSD trading quality',
  'Signal Confluence Rate',
  'Multi-Model Oversight',
  'AI Pattern Recognition',
  'Automated scanning for double bottoms, head & shoulders, order blocks, and Liquidity Sweeps in real time across M5 to D1 timeframes.',
  'Real-time AI',
  'Multi-Model Confluence',
  'Dual AI models cross-examine technical signals and macroeconomic sentiment to produce a 0–100% Confluence Score before you enter.',
  'Dual AI Verification',
  'Risk & Order Calculator',
  'Institutional lot size computation based on account equity, maximum risk % per trade, spread buffer, and precise pip distance.',
  '1-Click Execution',
  'DavinTrade combines ultra-low latency price monitoring with cutting-edge conversational AI models to give you an unshakeable market edge.',
  'Next-generation conversational AI trading intelligence for Gold (XAUUSD) fractal analytics and precision algorithmic execution.',
  'Conversational Quantitative SaaS',
  'AI SaaS',
  'Online 24/7 • Sub-2min Response',
  'Precision Gold Analytics Powered by',
  'Conversational AI',
  'We built DavinTrade because retail traders deserve the same quantitative rigor, real-time fractal signal precision, and sub-second execution telemetry that institutional desks use every day.',
  'One primary asset, engineered with absolute mathematical depth. XAUUSD across M5 and M15 with full fractal analysis and quantitative harmonic models, instead of shallow alerts across hundreds of noisy symbols.',
  'Signal, Not Noise',
  'Real-time automated validation filters every tick. Alerts trigger only when multi-timeframe fractal alignment, momentum exhaustion, and institutional volume thresholds are strictly satisfied.',
  'Conversational Quantitative AI',
  'Ask Davin AI anything about current market structure, support/resistance clustering, macroeconomic calendar risks, or strategy setups in natural language 24/7.',
  'Total Transparency & Speed',
  'Sub-millisecond MT5 execution pipes, zero black-box promises, clear risk-to-reward metrics, and verified public performance telemetry.',
  'Tick Processing Latency',
  'Platform Uptime',
  'AI Copilot Availability',
  'Rule-Based Logic',
  'Complete reference for trading workspaces, algorithmic signals, conversational AI, billing, and API endpoints.',
  'Search topics, signals, webhooks...',
  '2. Conversational AI Copilot',
  'How to interact with Davin AI for market structure queries, harmonic levels, and risk calculations.',
  'Click the AI Mascot chat trigger at the bottom right of any workspace or terminal.',
  'Ask prompts such as "Summarize current XAUUSD M15 fractal structure" or "What is today\'s key liquidity pool?".',
  'Davin AI references live order flow, MT5 tick feeds, and historical volatility matrices.',
  'Understanding M5/M15 fractal markers, liquidity sweeps, and trend alignment metrics.',
  'Creating custom price triggers, fractal breach alerts, and webhook notifications.',
  'Navigate to /alerts/new to build conditional trigger logic.',
  'Select delivery methods: In-app real-time popups, sound pings, Telegram bot, or custom webhook JSON payloads.',
  'Monitor alert execution velocity and historical triggers in /alerts.',
  '/free provides delayed sample telemetry and baseline charts. /terminal delivers zero-latency tick updates, advanced fractal triggers, multi-timeframe overlays, and unrestricted Davin AI analysis.',
  'Response within 4 hours',
  'Conversational AI Copilot & Unified Multi-Language Workspaces',
  'Integrated 24/7 Davin AI conversational widget across all terminals and settings pages.',
  'Follow the evolution of our quantitative AI trading platform, feature rollouts, and infrastructure enhancements.',
  'Detailed commission statements with PDF/CSV export support.',
  'Sub-Millisecond MT5 WebSocket Telemetry Engine',
  'Redesigned low-latency tick pipeline for Spot Gold (XAUUSD).',
  'Multi-channel alert dispatch (In-app, Telegram bot, custom Webhooks).',
  'Decoding Gold Fractal Geometry: Multi-Timeframe Alignment on M5 and M15',
  'How 5-bar mathematical pivot structures identify liquidity sweeps before institutional breakout extensions materialize.',
  '6 min read',
  'Conversational Quantitative Copilots: Transforming Raw Tick Feeds into Natural Insights',
  'Why LLMs combined with sub-millisecond MT5 tick feeds give retail traders real-time statistical confidence without cluttered screen fatigue.',
  '8 min read',
  'Asymmetric Risk-to-Reward: Surviving Gold Volatility During Macroeconomic Releases',
  'Quantitative risk rules for managing position sizing and volatility expansion around CPI and FOMC announcements.',
  '5 min read',
  'Read in Terminal',
  'Get Weekly Quantitative Alpha Directly to Your Inbox',
  'Zero spam. Strictly fractal levels, volatility previews, and AI signal recaps.',
  'Enter your email',
  'Deep dives into quantitative trading, fractal market structures, and conversational AI architecture.',
  'Fractal Models',
  'AI Research',
  'Market Insights',
  'Full XAUUSD data access, read-only alerts',
  'Multi-Currency Local Checkout (£, ₹, ₫, ฿, ₦, Rs)',
  'Conversational AI market analysis via Davin AI',
  'Custom price and line-touch alert notifications (PRO)',
  'While DavinTrade AI strives to maintain sub-second data throughput via MetaTrader 5 (MT5) gateways and redundant WebSocket infrastructure, network disruptions, broker server lags, or internet connection outages may delay or distort real-time alerts. DavinTrade AI accepts no liability for losses resulting from connectivity failures.',
  'We accept major credit/debit cards, PromptPay (Thailand), Pix (Brazil), and localized bank transfers via dLocal and Stripe.',
  '5. Subscriptions, Invoicing & dLocal/Stripe Billing',
  'Managing PRO access, localized payment gateways, and recurring invoices.',
  'Upgrade seamlessly through /checkout supporting Credit Cards, PromptPay, Pix, and regional bank transfers via dLocal & Stripe.',
  "Hello! I am Davin AI Support Specialist. I'm here to assist you with DavinTrade SaaS features, terminal configurations, and account billing.",
  'DavinTrade SaaS offers a 4-Panel AI Analyst Workbench with real-time TradingView lightweight charts, dual AI model confluence scoring, and sub-500ms server-side price breach alerts across Forex, Commodities, and Crypto.',
  'Our technical support team monitors server-side price breach rules evaluated every 500ms. If you experience latency or chart sync issues, try refreshing your session or configuring custom line alerts in the Alert Rules Manager.',
  'The PRO Tier unlocks the full 4-panel resizable workbench, unlimited 500ms line alerts, dual AI model confluence validation, and multi-currency local checkout (GBP £, INR ₹, VND ₫, THB ฿, etc.).',
  'Billing is processed securely via Stripe & dLocal emerging market gateways. You can view, download, or update payment preferences in Settings -> Billing & Invoices.',
  'DavinTrade AI makes no representation or warranty, express or implied, that any alert, fractal marker, AI conversational output, or drawing produced by the platform will be profitable or will not result in losses. Any testimonials, examples, or case studies presented represent exceptional results and are not intended to represent or guarantee that anyone will achieve the same or similar results.',
  'PRO subscriptions are billed in advance on a recurring monthly or annual basis. You may cancel at any time through /settings/billing prior to the renewal date. All payments are processed securely through accredited payment partners including dLocal and Stripe.',
  'Welcome to DavinTrade Support Centre! How can our AI Quantitative Team assist you today?',
];

/** The approved English of every new literal-English key, per English locale. */
const ENGLISH: Record<string, Record<string, string>> = {
  'en-US': {
    'Mathematical models and charts for analyzing XAUUSD on M5 and M15.':
      'Mathematical models and charts for analyzing XAUUSD on M5 and M15.',
    'Multi-Timeframe Overlay': 'Multi-Timeframe Overlay',
    'Show the M5 channel on your M15 chart to compare both timeframes.':
      'Show the M5 channel on your M15 chart to compare both timeframes.',
    'DavinTrade brings XAUUSD charts and PRO price alerts into one place. It places no orders.':
      'DavinTrade brings XAUUSD charts and PRO price alerts into one place. It places no orders.',
    'Charts and price alerts for Gold (XAUUSD) on M5 and M15. DavinTrade places no orders.':
      'Charts and price alerts for Gold (XAUUSD) on M5 and M15. DavinTrade places no orders.',
    'PRO Terminal': 'PRO Terminal',
    'XAUUSD Charts & Alerts': 'XAUUSD Charts & Alerts',
    'Precision Gold Analytics for': 'Precision Gold Analytics for',
    'We built DavinTrade so retail traders can study gold with mathematical models, charts and price alerts in one place.':
      'We built DavinTrade so retail traders can study gold with mathematical models, charts and price alerts in one place.',
    'One primary asset: XAUUSD on M5 and M15, with fractal markers and channel models.':
      'One primary asset: XAUUSD on M5 and M15, with fractal markers and channel models.',
    'Alerts You Define': 'Alerts You Define',
    'A price alert triggers when XAUUSD reaches the level you set.':
      'A price alert triggers when XAUUSD reaches the level you set.',
    'Clear Limits': 'Clear Limits',
    'DavinTrade is an analysis tool. It places no orders, gives no financial advice and promises no result.':
      'DavinTrade is an analysis tool. It places no orders, gives no financial advice and promises no result.',
    'Guides for the workspaces, charts, alerts, billing and the affiliate program.':
      'Guides for the workspaces, charts, alerts, billing and the affiliate program.',
    'Search topics, charts, alerts...': 'Search topics, charts, alerts...',
    '2. AI Analyst': '2. AI Analyst',
    'The live AI Analyst is not available yet.':
      'The live AI Analyst is not available yet.',
    'The chat button in the corner opens the Support Centre, not a market analyst.':
      'The chat button in the corner opens the Support Center, not a market analyst.',
    'Understanding M5/M15 fractal markers and multi-timeframe channels.':
      'Understanding M5/M15 fractal markers and multi-timeframe channels.',
    'Creating price alerts for XAUUSD.': 'Creating price alerts for XAUUSD.',
    'Go to /alerts/new and set a price level (PRO).':
      'Go to /alerts/new and set a price level (PRO).',
    'Our server checks your alerts and marks triggered ones on your Alerts page.':
      'Our server checks your alerts and marks triggered ones on your Alerts page.',
    'See your active and triggered alerts in /alerts.':
      'See your active and triggered alerts in /alerts.',
    '5. Subscriptions, Invoicing & Billing':
      '5. Subscriptions, Invoicing & Billing',
    'Managing PRO access and recurring invoices.':
      'Managing PRO access and recurring invoices.',
    'Upgrade through /checkout. Payments are processed by Stripe.':
      'Upgrade through /checkout. Payments are processed by Stripe.',
    'Both show XAUUSD M5 and M15 charts. /terminal is for PRO and adds the multi-timeframe overlay, price alerts and charts without the watermark.':
      'Both show XAUUSD M5 and M15 charts. /terminal is for PRO and adds the multi-timeframe overlay, price alerts and charts without the watermark.',
    'Payments are processed by Stripe. The checkout page shows the payment methods available to you.':
      'Payments are processed by Stripe. The checkout page shows the payment methods available to you.',
    'Multi-Language Workspaces': 'Multi-Language Workspaces',
    'Follow the evolution of our platform, feature rollouts, and infrastructure enhancements.':
      'Follow the evolution of our platform, feature rollouts, and infrastructure enhancements.',
    'Detailed commission statements with CSV export support.':
      'Detailed commission statements with CSV export support.',
    'MT5 Data Pipeline for Gold': 'MT5 Data Pipeline for Gold',
    'Redesigned data pipeline for Spot Gold (XAUUSD).':
      'Redesigned data pipeline for Spot Gold (XAUUSD).',
    'No articles yet.': 'No articles yet.',
    'Notes on quantitative trading and gold market structure.':
      'Notes on quantitative trading and gold market structure.',
    'Full XAUUSD M5 and M15 data access': 'Full XAUUSD M5 and M15 data access',
    'Custom price alerts (PRO)': 'Custom price alerts (PRO)',
    'While DavinTrade AI aims to keep data and alerts current via MetaTrader 5 (MT5) gateways, network disruptions, broker server lags, or internet connection outages may delay or distort real-time alerts. DavinTrade AI accepts no liability for losses resulting from connectivity failures.':
      'While DavinTrade AI aims to keep data and alerts current via MetaTrader 5 (MT5) gateways, network disruptions, broker server lags, or internet connection outages may delay or distort real-time alerts. DavinTrade AI accepts no liability for losses resulting from connectivity failures.',
    'Hello! This is DavinTrade Support. Ask about features, your account or billing.':
      'Hello! This is DavinTrade Support. Ask about features, your account or billing.',
    'DavinTrade shows XAUUSD charts on M5 and M15, with price alerts for PRO members.':
      'DavinTrade shows XAUUSD charts on M5 and M15, with price alerts for PRO members.',
    'Our server checks price alerts and marks triggered ones on your Alerts page. If a chart looks out of date, refresh the page.':
      'Our server checks price alerts and marks triggered ones on your Alerts page. If a chart looks out of date, refresh the page.',
    'PRO adds the multi-timeframe overlay and up to 100 price alerts. See the Pricing page.':
      'PRO adds the multi-timeframe overlay and up to 100 price alerts. See the Pricing page.',
    'Payments are processed by Stripe. You can view invoices and update payment details in Settings -> Billing & Invoices.':
      'Payments are processed by Stripe. You can view invoices and update payment details in Settings -> Billing & Invoices.',
    'Welcome to DavinTrade Support Centre! How can we help you today?':
      'Welcome to DavinTrade Support Center! How can we help you today?',
    'DavinTrade AI makes no representation or warranty, express or implied, that any alert, fractal marker, AI conversational output, or drawing produced by the platform will be profitable or will not result in losses.':
      'DavinTrade AI makes no representation or warranty, express or implied, that any alert, fractal marker, AI conversational output, or drawing produced by the platform will be profitable or will not result in losses.',
    'PRO subscriptions are billed in advance on a recurring monthly or annual basis. You may cancel at any time through /settings/billing prior to the renewal date. All payments are processed securely by our payment partner, Stripe.':
      'PRO subscriptions are billed in advance on a recurring monthly or annual basis. You may cancel at any time through /settings/billing prior to the renewal date. All payments are processed securely by our payment partner, Stripe.',
  },
  'en-GB': {
    'Mathematical models and charts for analyzing XAUUSD on M5 and M15.':
      'Mathematical models and charts for analysing XAUUSD on M5 and M15.',
    'Multi-Timeframe Overlay': 'Multi-Timeframe Overlay',
    'Show the M5 channel on your M15 chart to compare both timeframes.':
      'Show the M5 channel on your M15 chart to compare both timeframes.',
    'DavinTrade brings XAUUSD charts and PRO price alerts into one place. It places no orders.':
      'DavinTrade brings XAUUSD charts and PRO price alerts into one place. It places no orders.',
    'Charts and price alerts for Gold (XAUUSD) on M5 and M15. DavinTrade places no orders.':
      'Charts and price alerts for Gold (XAUUSD) on M5 and M15. DavinTrade places no orders.',
    'PRO Terminal': 'PRO Terminal',
    'XAUUSD Charts & Alerts': 'XAUUSD Charts & Alerts',
    'Precision Gold Analytics for': 'Precision Gold Analytics for',
    'We built DavinTrade so retail traders can study gold with mathematical models, charts and price alerts in one place.':
      'We built DavinTrade so retail traders can study gold with mathematical models, charts and price alerts in one place.',
    'One primary asset: XAUUSD on M5 and M15, with fractal markers and channel models.':
      'One primary asset: XAUUSD on M5 and M15, with fractal markers and channel models.',
    'Alerts You Define': 'Alerts You Define',
    'A price alert triggers when XAUUSD reaches the level you set.':
      'A price alert triggers when XAUUSD reaches the level you set.',
    'Clear Limits': 'Clear Limits',
    'DavinTrade is an analysis tool. It places no orders, gives no financial advice and promises no result.':
      'DavinTrade is an analysis tool. It places no orders, gives no financial advice and promises no result.',
    'Guides for the workspaces, charts, alerts, billing and the affiliate program.':
      'Guides for the workspaces, charts, alerts, billing and the affiliate programme.',
    'Search topics, charts, alerts...': 'Search topics, charts, alerts...',
    '2. AI Analyst': '2. AI Analyst',
    'The live AI Analyst is not available yet.':
      'The live AI Analyst is not available yet.',
    'The chat button in the corner opens the Support Centre, not a market analyst.':
      'The chat button in the corner opens the Support Centre, not a market analyst.',
    'Understanding M5/M15 fractal markers and multi-timeframe channels.':
      'Understanding M5/M15 fractal markers and multi-timeframe channels.',
    'Creating price alerts for XAUUSD.': 'Creating price alerts for XAUUSD.',
    'Go to /alerts/new and set a price level (PRO).':
      'Go to /alerts/new and set a price level (PRO).',
    'Our server checks your alerts and marks triggered ones on your Alerts page.':
      'Our server checks your alerts and marks triggered ones on your Alerts page.',
    'See your active and triggered alerts in /alerts.':
      'See your active and triggered alerts in /alerts.',
    '5. Subscriptions, Invoicing & Billing':
      '5. Subscriptions, Invoicing & Billing',
    'Managing PRO access and recurring invoices.':
      'Managing PRO access and recurring invoices.',
    'Upgrade through /checkout. Payments are processed by Stripe.':
      'Upgrade through /checkout. Payments are processed by Stripe.',
    'Both show XAUUSD M5 and M15 charts. /terminal is for PRO and adds the multi-timeframe overlay, price alerts and charts without the watermark.':
      'Both show XAUUSD M5 and M15 charts. /terminal is for PRO and adds the multi-timeframe overlay, price alerts and charts without the watermark.',
    'Payments are processed by Stripe. The checkout page shows the payment methods available to you.':
      'Payments are processed by Stripe. The checkout page shows the payment methods available to you.',
    'Multi-Language Workspaces': 'Multi-Language Workspaces',
    'Follow the evolution of our platform, feature rollouts, and infrastructure enhancements.':
      'Follow the evolution of our platform, feature rollouts, and infrastructure enhancements.',
    'Detailed commission statements with CSV export support.':
      'Detailed commission statements with CSV export support.',
    'MT5 Data Pipeline for Gold': 'MT5 Data Pipeline for Gold',
    'Redesigned data pipeline for Spot Gold (XAUUSD).':
      'Redesigned data pipeline for Spot Gold (XAUUSD).',
    'No articles yet.': 'No articles yet.',
    'Notes on quantitative trading and gold market structure.':
      'Notes on quantitative trading and gold market structure.',
    'Full XAUUSD M5 and M15 data access': 'Full XAUUSD M5 and M15 data access',
    'Custom price alerts (PRO)': 'Custom price alerts (PRO)',
    'While DavinTrade AI aims to keep data and alerts current via MetaTrader 5 (MT5) gateways, network disruptions, broker server lags, or internet connection outages may delay or distort real-time alerts. DavinTrade AI accepts no liability for losses resulting from connectivity failures.':
      'While DavinTrade AI aims to keep data and alerts current via MetaTrader 5 (MT5) gateways, network disruptions, broker server lags, or internet connection outages may delay or distort real-time alerts. DavinTrade AI accepts no liability for losses resulting from connectivity failures.',
    'Hello! This is DavinTrade Support. Ask about features, your account or billing.':
      'Hello! This is DavinTrade Support. Ask about features, your account or billing.',
    'DavinTrade shows XAUUSD charts on M5 and M15, with price alerts for PRO members.':
      'DavinTrade shows XAUUSD charts on M5 and M15, with price alerts for PRO members.',
    'Our server checks price alerts and marks triggered ones on your Alerts page. If a chart looks out of date, refresh the page.':
      'Our server checks price alerts and marks triggered ones on your Alerts page. If a chart looks out of date, refresh the page.',
    'PRO adds the multi-timeframe overlay and up to 100 price alerts. See the Pricing page.':
      'PRO adds the multi-timeframe overlay and up to 100 price alerts. See the Pricing page.',
    'Payments are processed by Stripe. You can view invoices and update payment details in Settings -> Billing & Invoices.':
      'Payments are processed by Stripe. You can view invoices and update payment details in Settings -> Billing & Invoices.',
    'Welcome to DavinTrade Support Centre! How can we help you today?':
      'Welcome to DavinTrade Support Centre! How can we help you today?',
    'DavinTrade AI makes no representation or warranty, express or implied, that any alert, fractal marker, AI conversational output, or drawing produced by the platform will be profitable or will not result in losses.':
      'DavinTrade AI makes no representation or warranty, express or implied, that any alert, fractal marker, AI conversational output, or drawing produced by the platform will be profitable or will not result in losses.',
    'PRO subscriptions are billed in advance on a recurring monthly or annual basis. You may cancel at any time through /settings/billing prior to the renewal date. All payments are processed securely by our payment partner, Stripe.':
      'PRO subscriptions are billed in advance on a recurring monthly or annual basis. You may cancel at any time through /settings/billing prior to the renewal date. All payments are processed securely by our payment partner, Stripe.',
  },
};

/** Dotted keys whose text was rewritten, with the English now approved. */
const REWRITTEN: Record<string, string> = {
  'academy.meta_description':
    'Video lessons on trading basics, risk management and using DavinTrade appear here when published.',
  'academy.hero_subtitle':
    'Video lessons on trading basics, risk management and using DavinTrade appear here when published.',
  'academy.cta_subtitle':
    'Upgrade to PRO for price alerts and the multi-timeframe overlay, or introduce other traders to DavinTrade as an affiliate.',
  'academy.sidebar_cta_subtitle':
    'Get price alerts and the multi-timeframe overlay with DavinTrade PRO.',
  'pricing.approx_note':
    'Prices in {currency} are approximate: converted from USD at a recent market rate. **Card payments are charged in USD ({usdPrice})**, and your bank converts them at its own rate.',
};

const placeholders = (text: string): string[] =>
  (text.match(/\{\w+\}/g) ?? []).sort();

describe('marketing claims in the 20 dictionaries (TA-P10)', () => {
  it('covers the 20 dictionaries', () => {
    expect(CODES).toHaveLength(20);
  });

  it.each(CODES)('%s dropped the keys that made false claims', (code) => {
    const dictionary = read(code);
    expect(REMOVED.filter((key) => key in dictionary)).toEqual([]);
  });

  it.each(CODES)('%s has every new key', (code) => {
    const dictionary = read(code);
    const wanted = [
      ...Object.keys(ENGLISH['en-US'] ?? {}),
      ...Object.keys(REWRITTEN),
    ];
    expect(wanted.filter((key) => !(dictionary[key] ?? '').trim())).toEqual([]);
  });

  it.each(CODES)('%s names no dLocal in the rewritten text', (code) => {
    const dictionary = read(code);
    for (const key of [
      ...Object.keys(ENGLISH['en-US'] ?? {}),
      ...Object.keys(REWRITTEN),
    ]) {
      expect(dictionary[key]).not.toMatch(/dLocal|PromptPay/);
    }
  });

  it.each(CODES.filter((code) => !code.startsWith('en-')))(
    '%s translates the new text and keeps its placeholders',
    (code) => {
      const dictionary = read(code);
      // a product name is the same in every language
      const SAME_EVERYWHERE = ['PRO Terminal'];
      for (const [key, english] of Object.entries(REWRITTEN)) {
        expect(dictionary[key]).not.toBe(english);
        expect(placeholders(dictionary[key] ?? '')).toEqual(
          placeholders(english)
        );
      }
      for (const key of Object.keys(ENGLISH['en-US'] ?? {})) {
        if (!SAME_EVERYWHERE.includes(key)) {
          expect(dictionary[key]).not.toBe(key);
        }
      }
    }
  );

  it.each(['en-US', 'en-GB'])('%s carries the approved English', (code) => {
    const dictionary = read(code);
    for (const [key, english] of Object.entries(ENGLISH[code] ?? {})) {
      expect(dictionary[key]).toBe(english);
    }
    for (const [key, english] of Object.entries(REWRITTEN)) {
      expect(dictionary[key]).toBe(english);
    }
  });
});
