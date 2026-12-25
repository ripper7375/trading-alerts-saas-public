import { Inter } from 'next/font/google';

/**
 * The site font, loaded once for the two files that render a document: the
 * root layout, and global-error, which replaces it.
 */
export const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
  fallback: ['system-ui', 'arial', 'sans-serif'],
  adjustFontFallback: true,
});
