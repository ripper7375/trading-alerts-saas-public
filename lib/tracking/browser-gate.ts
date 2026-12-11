/**
 * When the browser may tell anyone anything (orders TA-T3 and TA-T4, plan §6.4,
 * `.claude/rules/pixel-privacy-paths.md`). One reading of consent and of the address for the Pixel
 * tracker, the preview events and the upgrade page. Client-safe: no React.
 */
import {
  CONSENT_COOKIE_NAME,
  isMarketingConsented,
} from '@/lib/consent/consent';
import { isPixelSafeUrl } from '@/lib/consent/paths';

/** Reject was pressed and the save is not answered yet: the cookie still says accept. */
let withdrawalPending = false;

export function setWithdrawalPending(pending: boolean): void {
  withdrawalPending = pending;
}

function consentCookie(): string | undefined {
  const prefix = `${CONSENT_COOKIE_NAME}=`;
  const found = document.cookie
    .split('; ')
    .find((part) => part.startsWith(prefix));
  return found?.slice(prefix.length);
}

/** Another tab may have withdrawn since this one read its choice. */
export function cookieWithdrawn(): boolean {
  const value = consentCookie();
  return value !== undefined && !isMarketingConsented(value);
}

/** For code outside the consent context: a current Accept, and no Reject on its way. */
export function hasBrowserConsent(): boolean {
  return !withdrawalPending && isMarketingConsented(consentCookie());
}

export function isSafeReferrer(): boolean {
  if (!document.referrer) return true;
  try {
    const from = new URL(document.referrer);
    return (
      from.origin !== window.location.origin ||
      isPixelSafeUrl(from.pathname, from.search)
    );
  } catch {
    return true;
  }
}

/** Whether the Pixel may be called here: it sends this address and the referrer with the event. */
export function isReportableAddress(): boolean {
  return (
    isPixelSafeUrl(window.location.pathname, window.location.search) &&
    isSafeReferrer()
  );
}
