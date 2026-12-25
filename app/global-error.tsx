'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AlertOctagon, RefreshCw, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  APPEARANCE_COOKIE_NAME,
  sanitizeAppearanceSettings,
} from '@/lib/appearance/types';
import { loadDictionary } from '@/lib/i18n/client-dictionaries';
import { isSupportedLanguage, textDirection } from '@/lib/i18n/languages';
import { LOCALE_COOKIE } from '@/lib/i18n/locale-resolver';
import { inter } from './fonts';
import './globals.css';

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match?.[1] ? decodeURIComponent(match[1]) : '';
}

/**
 * The language cookie, if it names a supported language. This page replaces
 * the root layout, so LocaleProvider is not available here.
 */
function cookieLanguage(): string {
  const value = readCookie(LOCALE_COOKIE);
  return isSupportedLanguage(value) ? value : 'en-GB';
}

/**
 * The theme the visitor was looking at. AppearanceProvider is gone with the
 * root layout, but its class is still on <html> during this page's first
 * render. Without one (the first load failed), the appearance cookie, then the
 * system setting.
 */
function visitorTheme(): 'dark' | 'light' {
  if (typeof document === 'undefined') return 'light';
  const current = document.documentElement.classList;
  if (current.contains('dark')) return 'dark';
  if (current.contains('light')) return 'light';

  let stored: unknown;
  try {
    stored = JSON.parse(readCookie(APPEARANCE_COOKIE_NAME));
  } catch {
    stored = undefined;
  }
  const { theme } = sanitizeAppearanceSettings(stored);
  if (theme !== 'system') return theme;
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches
    ? 'dark'
    : 'light';
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Read in the initialiser: by the first effect, React has cleared <html>.
  const [theme] = useState(visitorTheme);
  const [language, setLanguage] = useState('en-GB');
  const [dict, setDict] = useState<Record<string, string>>({});
  const t = (key: string, fallback: string): string => dict[key] ?? fallback;

  useEffect(() => {
    // The digest ties this to the server log line for the same failure.
    console.error('Global application error:', error, {
      digest: error.digest,
    });
  }, [error]);

  useEffect(() => {
    const lang = cookieLanguage();
    setLanguage(lang);
    let cancelled = false;
    // Never import() a path built from `lang`: the production bundle held
    // en-GB.json alone for one. This loader names every language literally,
    // and resolves to English rather than rejecting.
    void loadDictionary(lang).then((dictionary) => {
      if (!cancelled) setDict(dictionary);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <html
      lang={language}
      dir={textDirection(language)}
      className={`${inter.variable} ${theme}`}
      style={{ colorScheme: theme }}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen items-center justify-center bg-slate-50 p-4 font-sans text-slate-900 antialiased dark:bg-[#050609] dark:text-slate-100">
        <Card className="w-full max-w-md space-y-6 border-rose-500/30 bg-white/95 p-6 text-center shadow-2xl backdrop-blur-2xl dark:bg-[#0a0d18]/95">
          <div className="flex justify-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400">
              <AlertOctagon className="h-8 w-8" />
            </div>
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
              {t('errors.global.title', 'System Error Encountered')}
            </h1>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {t(
                'errors.global.body',
                'An unexpected application exception occurred. Our diagnostic telemetry has recorded this incident.'
              )}
            </p>
            {error.digest && (
              <div className="pt-1">
                <span className="rounded border border-rose-500/30 bg-rose-50 px-2 py-0.5 font-mono text-[10px] text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                  {t('errors.global.digest', 'Digest:')} {error.digest}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2.5">
            <Button
              onClick={() => reset()}
              className="w-full bg-amber-500 font-bold text-slate-950 hover:bg-amber-400"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              {t('errors.page.try_again', 'Try again')}
            </Button>

            <Link href="/" className="w-full">
              <Button
                variant="outline"
                className="w-full border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#070912] dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Home className="mr-2 h-4 w-4" />
                {t('errors.global.home', 'Return to Safe Home')}
              </Button>
            </Link>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('errors.page.persists', 'If the problem persists, please')}{' '}
            <a
              href="mailto:support@davintrade.app"
              className="text-amber-700 underline underline-offset-4 hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300"
            >
              {t('errors.page.contact_support', 'contact support')}
            </a>
            .
          </p>
        </Card>
      </body>
    </html>
  );
}
