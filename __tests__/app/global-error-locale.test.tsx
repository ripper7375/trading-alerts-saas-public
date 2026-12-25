/**
 * app/global-error.tsx replaces the root layout, so it has to bring the
 * visitor's language, theme and the site font with it.
 *
 * It used to `import()` a dictionary path built from the language cookie.
 * Jest resolves such a path, but the production bundle held en-GB.json alone:
 * every other language was rejected with MODULE_NOT_FOUND, the rejection was
 * swallowed and the page stayed English. Rendering the page here cannot see
 * that. What can: the words come from the loader that has a literal import()
 * per language, and no import() path is built at run time.
 *
 * @module __tests__/app/global-error-locale.test
 */

import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, render, waitFor } from '@testing-library/react';

import GlobalError from '@/app/global-error';
import { APPEARANCE_COOKIE_NAME } from '@/lib/appearance/types';
import { loadDictionary } from '@/lib/i18n/client-dictionaries';
import ar from '@/lib/i18n/dictionaries/ar.json';
import enGB from '@/lib/i18n/dictionaries/en-GB.json';
import { LOCALE_COOKIE } from '@/lib/i18n/locale-resolver';

jest.mock('@/lib/i18n/client-dictionaries', () => {
  const actual = jest.requireActual('@/lib/i18n/client-dictionaries');
  return { ...actual, loadDictionary: jest.fn(actual.loadDictionary) };
});

const WORDS = [
  'errors.global.title',
  'errors.global.body',
  'errors.global.digest',
  'errors.global.home',
  'errors.page.try_again',
  'errors.page.persists',
  'errors.page.contact_support',
] as const;

let consoleError: jest.SpyInstance;

beforeEach(() => {
  jest.mocked(loadDictionary).mockClear();
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {
    /* the boundary logs on purpose */
  });
});

afterEach(() => {
  consoleError.mockRestore();
  document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0`;
});

// The page renders its own <html> and <body>: React takes those over as the
// document's, so everything is read from the document, not the container.
async function renderWithCookie(language?: string): Promise<void> {
  if (language) document.cookie = `${LOCALE_COOKIE}=${language}; path=/`;
  const error = Object.assign(new Error('boom'), { digest: 'dg_1' });
  await act(async () => {
    render(<GlobalError error={error} reset={jest.fn()} />);
  });
}

const pageText = (): string => document.documentElement.textContent ?? '';

describe('app/global-error.tsx: the visitor’s language', () => {
  it('shows every sentence in the language of the cookie', async () => {
    await renderWithCookie('ar');

    await waitFor(() => {
      for (const key of WORDS) expect(pageText()).toContain(ar[key]);
    });
    expect(document.documentElement.getAttribute('lang')).toBe('ar');
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    expect(loadDictionary).toHaveBeenCalledWith('ar');
  });

  it('is English for a visitor with no language cookie', async () => {
    await renderWithCookie();

    for (const key of WORDS) expect(pageText()).toContain(enGB[key]);
    expect(document.documentElement.getAttribute('lang')).toBe('en-GB');
    expect(document.documentElement.getAttribute('dir')).toBe('ltr');
  });
});

describe('app/global-error.tsx: the site font', () => {
  it('defines and applies it, as the root layout does', async () => {
    await renderWithCookie();

    // next/jest's next/font mock names the CSS-variable class 'variable'.
    expect(document.documentElement.classList.contains('variable')).toBe(true);
    expect(document.body.classList.contains('font-sans')).toBe(true);
  });
});

describe('app/global-error.tsx: the visitor’s theme', () => {
  const root = (): DOMTokenList => document.documentElement.classList;

  function themeCookie(theme: string): void {
    const value = encodeURIComponent(JSON.stringify({ theme }));
    document.cookie = `${APPEARANCE_COOKIE_NAME}=${value}; path=/`;
  }

  function systemPrefersDark(matches: boolean): void {
    window.matchMedia = jest.fn(() => ({ matches }) as MediaQueryList);
  }

  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    document.cookie = `${APPEARANCE_COOKIE_NAME}=; path=/; max-age=0`;
    document.documentElement.className = '';
  });

  it.each(['dark', 'light'])(
    'keeps the %s theme of the page that failed',
    async (theme) => {
      // The cookie is stale: the failure may be the save that would write it.
      themeCookie(theme === 'dark' ? 'light' : 'dark');
      root().add(theme);

      await renderWithCookie();

      expect(root().contains(theme)).toBe(true);
      expect(document.documentElement.style.colorScheme).toBe(theme);
    }
  );

  it('reads the appearance cookie when the page left no theme', async () => {
    themeCookie('dark');
    systemPrefersDark(false);

    await renderWithCookie();

    expect(root().contains('dark')).toBe(true);
  });

  it.each([
    [true, 'dark'],
    [false, 'light'],
  ])('follows the system (prefers dark: %s)', async (prefersDark, theme) => {
    systemPrefersDark(prefersDark);

    await renderWithCookie();

    expect(root().contains(theme)).toBe(true);
  });
});

describe('import() paths', () => {
  const root = path.resolve(__dirname, '../..');

  function sourceFiles(directory: string): string[] {
    return fs
      .readdirSync(path.join(root, directory), { withFileTypes: true })
      .flatMap((entry) => {
        const child = `${directory}/${entry.name}`;
        if (entry.isDirectory()) return sourceFiles(child);
        return /\.tsx?$/.test(entry.name) ? [child] : [];
      });
  }

  it('are never built at run time in app code', () => {
    const offenders = ['app', 'components', 'hooks', 'lib']
      .flatMap(sourceFiles)
      .filter((file) =>
        /\bimport\(\s*`[^`]*\$\{/.test(
          fs.readFileSync(path.join(root, file), 'utf8')
        )
      );

    expect(offenders).toEqual([]);
  });
});
