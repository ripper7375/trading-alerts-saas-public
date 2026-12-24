/**
 * TA-P9: the dictionaries claim no Free/PRO feature the product does not have. Alerts are not sent by
 * e-mail, push or SMS; Free and PRO share one market feed; the AI Analyst is not available to anyone.
 */
import { describe, expect, it } from '@jest/globals';
import fs from 'fs';
import path from 'path';

import { fillPlanTerms } from '@/lib/billing/plan-terms-text';

const DIR = path.join(process.cwd(), 'lib/i18n/dictionaries');
const CODES = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.replace(/\.json$/, ''))
  .sort();
const read = (code: string): Record<string, string> =>
  JSON.parse(
    fillPlanTerms(
      fs.readFileSync(path.join(DIR, `${code}.json`), 'utf8').replace(/^﻿/, '')
    )
  ) as Record<string, string>;

/** Keys whose English made a claim that was removed. */
const REMOVED = [
  'Upgrade your account to unlock multi-timeframe channel overlays, 100 active price alerts, and priority updates for XAUUSD.',
  'Priority real-time market data updates.',
  'dashboard.feature_priority',
  'Sub-500ms Breach Alerts',
  'Set precise price breach and trendline alert triggers evaluated every 500ms on server-side engine with instant push notifications.',
  '<500ms Latency',
  'Alert Trigger Time',
  'Read-Only Analyst',
  'Ideal for beginner traders wanting read-only AI market history and live M5 XAUUSD charts.',
  'Read-Only Multi-Timeframe Terminal',
  'Live M5 XAUUSD Chart Stream',
  'Multi-Model AI Confluence (Pro)',
  'Full 4-Panel Workbench, dual AI model confluence score, sub-500ms alerts, & local multi-currency checkout.',
  'Full 4-Panel Resizable Workbench',
  'Dual AI Model Pattern Verification',
  'Start with our generous FREE tier or unlock full PRO multi-model AI capabilities.',
];

/** New literal-English keys: the key is the English text. */
const ADDED = [
  'Upgrade your account to unlock the multi-timeframe channel overlay and up to 100 active price alerts for XAUUSD.',
  'PRO chart tools and alerts',
  'Price Alerts',
  'Set price alerts on XAUUSD M5 and M15. Our server checks them and marks triggered alerts on your Alerts page.',
  'Start free, or upgrade to PRO for alerts and multi-timeframe charts.',
  'Live Charts',
  'Live XAUUSD M5 and M15 charts with no time limit.',
  'Multi-Timeframe Overlay (PRO)',
  'Multi-timeframe channel overlay, up to 100 price alerts, and charts without watermark.',
];

/** Dotted keys whose text was rewritten, with the English now approved. */
const REWRITTEN: Record<string, string> = {
  'alerts.upgrade_hero_desc':
    'PRO members can set up to 100 active price alerts for XAUUSD on M5 and M15, and see in the app which ones have triggered.',
  'settings.help.faq_alerts_q': 'How do price alerts work?',
  'settings.help.faq_alerts_a':
    'PRO subscribers can set up to 100 active price alerts on XAUUSD M5 and M15. Our server checks them and marks triggered alerts on your Alerts page.',
  'pricing.landing_price_alerts': 'Up to {count} Price Breach Alerts',
  'chat.free.body_planned':
    'Live AI Analyst questions are not available yet. PRO adds more chart tools and alerts.',
  'chat.demo.body_planned':
    'This is a recorded conversation, not live data. Asking your own questions is not available yet.',
};

describe('plan claims in the 20 dictionaries (TA-P9)', () => {
  it('covers the 20 dictionaries', () => {
    expect(CODES).toHaveLength(20);
  });

  it.each(CODES)('%s dropped the keys that made false claims', (code) => {
    const dictionary = read(code);
    expect(REMOVED.filter((key) => key in dictionary)).toEqual([]);
  });

  it.each(CODES)('%s has every new key', (code) => {
    const dictionary = read(code);
    const wanted = [...ADDED, ...Object.keys(REWRITTEN)];
    expect(wanted.filter((key) => !(dictionary[key] ?? '').trim())).toEqual([]);
  });

  it.each(CODES)('%s claims no SMS alerts or 500 ms figure', (code) => {
    const dictionary = read(code);
    for (const key of Object.keys(REWRITTEN)) {
      expect(dictionary[key]).not.toMatch(/SMS|500/);
    }
  });

  it.each(CODES.filter((code) => !code.startsWith('en-')))(
    '%s translates the new text',
    (code) => {
      const dictionary = read(code);
      for (const [key, english] of Object.entries(REWRITTEN)) {
        expect(dictionary[key]).not.toBe(english);
      }
      for (const key of ADDED) expect(dictionary[key]).not.toBe(key);
    }
  );

  it.each(['en-US', 'en-GB'])('%s carries the approved English', (code) => {
    const dictionary = read(code);
    for (const [key, english] of Object.entries(REWRITTEN)) {
      expect(dictionary[key]).toBe(english);
    }
    for (const key of ADDED) expect(dictionary[key]).toBe(key);
  });
});
