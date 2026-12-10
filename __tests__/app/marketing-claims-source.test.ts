/**
 * TA-P10: the sources of the public pages carry none of the removed claims. Read as text so that the
 * link-preview metadata, the manifest and every page string are covered without rendering them.
 */
import { describe, expect, it } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string): string =>
  fs.readFileSync(path.join(process.cwd(), file), 'utf8');

const FILES = [
  'app/layout.tsx',
  'public/manifest.json',
  'app/(marketing)/about/page.tsx',
  'app/(marketing)/docs/page.tsx',
  'app/(marketing)/help/page.tsx',
  'app/(marketing)/changelog/page.tsx',
  'app/(marketing)/blog/page.tsx',
  'app/(marketing)/academy/page.tsx',
  'app/(marketing)/academy/[id]/page.tsx',
  'app/(marketing)/terms/page.tsx',
  'app/(marketing)/disclaimer/page.tsx',
  'components/landing/landing-pricing.tsx',
  'components/pricing/tier-comparison.tsx',
  'components/chat-widget/chat-context.tsx',
  'lib/socket-client.ts',
];

const UNSUPPORTED: RegExp[] = [
  /Forex, (Commodities, and )?Crypto/i,
  /Davin AI (anything|references|conversational|Support Specialist|analysis)/i,
  /via Davin AI/i,
  /AI Quantitative Team/i,
  /99\.98/,
  /50ms/,
  /500ms/i,
  /sub-millisecond/i,
  /sub-second/i,
  /zero-latency/i,
  /telegram/i,
  /webhook JSON|webhook notifications|custom Webhooks/i,
  /harmonic/i,
  /PromptPay/,
  /dLocal (and|&)|(and|&) dLocal|via dLocal|dLocal\/Stripe/,
  /testimonials/i,
  /AI pattern recognition/i,
  /confluence/i,
  /read-only alerts/i,
  /Local Checkout/i,
  /Local payment methods/i,
  /Quantitative Alpha/i,
  /Response within 4 hours/i,
];

/**
 * WP-B4: the Thai bank transfer is real, behind `TH_TRANSFER_ENABLED`. A page
 * may name PromptPay inside that flag's own block and nowhere else, so the
 * block is cut out before the claims are looked for.
 */
const outsideThBlock = (source: string): string =>
  source.replace(
    /\{isThTransferEnabled\(\) && \(\s*<>[\s\S]*?<\/>\s*\)\}/g,
    ''
  );

describe.each(FILES)('%s (TA-P10)', (file) => {
  it('carries no removed claim', () => {
    const source = outsideThBlock(read(file));
    expect(
      UNSUPPORTED.filter((claim) => claim.test(source)).map(String)
    ).toEqual([]);
  });
});

describe('link previews and the app manifest (TA-P10)', () => {
  const DESCRIPTION =
    'XAUUSD charts on M5 and M15, with price alerts for PRO members. DavinTrade places no orders.';

  it('describes one market and says that no orders are placed', () => {
    const layout = read('app/layout.tsx');
    expect(layout).toContain(DESCRIPTION);
    expect(layout).toContain('DavinTrade - XAUUSD Charts and Price Alerts');
    expect(layout).not.toMatch(
      /forex signals|crypto alerts|trading signals|AI trading analyst/i
    );
    expect(layout).not.toMatch(/Real-Time Trading Signals|AI-powered/i);
  });

  it('gives the manifest the same description', () => {
    const manifest = JSON.parse(read('public/manifest.json')) as {
      description: string;
    };
    expect(manifest.description).toBe(DESCRIPTION);
  });
});
