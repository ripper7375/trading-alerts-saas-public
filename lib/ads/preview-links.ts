import {
  PREVIEW_LOGIN_PATH,
  PREVIEW_REGISTER_PATH,
} from '@/lib/ads/preview-clock';
import { isSupportedCountryPrefix } from '@/lib/i18n/locale-resolver';

/**
 * The country prefix of the page the visitor is on, with its slash (`/th`), or an empty string.
 * `/th/terminal-ads` -> `/th`; `/terminal-ads` -> ``. The preview's exits keep it, so a Thai visitor
 * lands on `/th/login` and `/th/register`.
 */
export function countryPrefixOf(pathname: string | null | undefined): string {
  const first = (pathname ?? '').split('/').filter(Boolean)[0]?.toLowerCase();
  return first && isSupportedCountryPrefix(first) ? `/${first}` : '';
}

/** `/login?from=terminal-ads&callbackUrl=%2Fterminal`, under the visitor's country prefix. */
export function previewLoginHref(pathname: string | null | undefined): string {
  return `${countryPrefixOf(pathname)}${PREVIEW_LOGIN_PATH}`;
}

/** `/register?callbackUrl=%2Fterminal`, under the visitor's country prefix. */
export function previewRegisterHref(
  pathname: string | null | undefined
): string {
  return `${countryPrefixOf(pathname)}${PREVIEW_REGISTER_PATH}`;
}

/** True for `/terminal-ads`, `/<cc>/terminal-ads` and anything below them (`/terminal-ads/preview-used`). */
export function isTerminalAdsPath(
  pathname: string | null | undefined
): boolean {
  const segments = (pathname ?? '').split('/').filter(Boolean);
  if (segments.length === 0) return false;
  const rest = isSupportedCountryPrefix(segments[0]?.toLowerCase())
    ? segments.slice(1)
    : segments;
  return rest[0] === 'terminal-ads';
}
