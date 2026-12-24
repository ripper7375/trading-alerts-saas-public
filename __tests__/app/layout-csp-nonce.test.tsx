/**
 * @jest-environment node
 *
 * CODE-11 (WS-18 Stage 1): the root layout puts the request's nonce on its own
 * two inline tags in <head>. Next.js adds the nonce to the scripts it
 * generates, never to these.
 */
import { renderToStaticMarkup } from 'react-dom/server';

const mockRequestHeaders: Record<string, string> = {};

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({ get: () => undefined })),
  headers: jest.fn(async () => new Headers(mockRequestHeaders)),
}));
// the price read is not what this test is about: no database, no Redis
jest.mock('@/lib/billing/public-config', () => ({
  seedPublicConfig: jest.fn(async () => ({
    source: 'fallback',
    publicPlans: ['monthly', 'yearly'],
  })),
}));
jest.mock('@/app/providers', () => ({
  Providers: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/lib/appearance/server-appearance', () => ({
  getServerAppearance: jest.fn(async () => ({
    theme: 'dark',
    accent: 'gold',
    chartUpColor: '#0f0',
    chartDownColor: '#f00',
    gridOpacity: 50,
  })),
}));
jest.mock('@/lib/fx/usd-rates', () => ({
  getDisplayUsdRates: jest.fn(async () => ({})),
}));

import RootLayout from '@/app/layout';

async function render(): Promise<string> {
  return renderToStaticMarkup(await RootLayout({ children: <p>page</p> }));
}

const openingTags = (html: string, name: 'script' | 'style'): string[] =>
  html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? [];

beforeEach(() => {
  delete mockRequestHeaders['x-nonce'];
});

describe('RootLayout and the CSP nonce', () => {
  it('puts the x-nonce request header on the inline <style> and <script>', async () => {
    mockRequestHeaders['x-nonce'] = 'dGVzdC1ub25jZQ==';

    const html = await render();

    expect(openingTags(html, 'style')).toEqual([
      '<style nonce="dGVzdC1ub25jZQ==">',
    ]);
    expect(openingTags(html, 'script')).toEqual([
      '<script nonce="dGVzdC1ub25jZQ==">',
    ]);
  });

  it('renders no nonce attribute when there is none', async () => {
    const html = await render();

    expect(openingTags(html, 'style')).toEqual(['<style>']);
    expect(openingTags(html, 'script')).toEqual(['<script>']);
    expect(html).not.toContain('nonce=');
  });
});
