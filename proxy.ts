import { NextRequest, NextResponse, type NextFetchEvent } from 'next/server';
import { getToken } from 'next-auth/jwt';

import {
  PREVIEW_USED_PATH,
  USED_COOKIE_NAME,
  USED_COOKIE_VALUE,
} from '@/lib/ads/preview-clock';
import { validateOrigin } from '@/lib/csrf';
import { SESSION_COOKIE_NAME } from '@/lib/operation-service/cookies';
import {
  CSP_HEADER,
  CSP_REPORT_ONLY_HEADER,
  NONCE_HEADER,
  buildContentSecurityPolicy,
  generateCspNonce,
} from '@/lib/security/csp';
import {
  COUNTRY_HEADER,
  LOCALE_COOKIE,
  isSupportedCountryPrefix,
  preferencesForCountryPrefix,
} from '@/lib/i18n/locale-resolver';
import { isSupportedLanguage } from '@/lib/i18n/languages';
import {
  REQUEST_METHOD_HEADER,
  REQUEST_PATH_HEADER,
} from '@/lib/security/user-ban/request-context';

// Session 3-3's "middleware guard" candidate step — the first proxy.ts
// this repo has ever had (every matched request passes through it, hence
// the conservative matcher below and the fail-open catch). Additive, not a
// cutover: getToken() reads the SAME cookie app/(dashboard)/layout.tsx
// already checks via getServerSession(authOptions), under the exact name/
// format NextAuth itself uses (F26) — a token minted by either the existing
// NextAuth flow or the new operation-service cookie-set route
// (app/api/auth/token-login) decodes identically here. Every real user
// today already carries a valid NextAuth cookie, so this changes nothing
// observable for them; it only adds an earlier, edge-level version of the
// same check the layout already performs (defense in depth / faster
// redirect), and gives the new token path something to be gated by.

// Session 6-5: exact-pathname allow-list, not a broader prefix carve-out —
// deletion-confirm/deletion-cancel are deliberately unauthenticated/optional-
// auth API routes (public, token-based email-link flow, zero session
// required per their own route handlers), so the pages that call them must
// stay reachable even when the /settings/:path* matcher below would
// otherwise redirect a logged-out visitor to /login before the page ever
// renders. Every other /settings/* route stays gated exactly as before.
const PUBLIC_SETTINGS_PATHS = new Set<string>([
  '/settings/account/delete/confirm',
  '/settings/account/delete/cancel',
]);

// Session 9-1: the set of prefixes the auth gate below applies to. Widened
// from a matcher-only list (pre-9-1) to an explicit array because the
// matcher now has to cover every path (for locale-prefix rewriting), so the
// auth gate needs its own path test rather than relying on the matcher to
// pre-filter which requests it sees.
const PROTECTED_PREFIXES = [
  '/dashboard',
  '/usage',
  '/alerts',
  '/charts',
  '/settings',
  '/admin',
  '/notifications',
  '/affiliate',
  // The reseller self-serve portal (/reseller/dashboard). The pages and /api/reseller/** also
  // check the reseller themselves; this adds the callbackUrl. The trailing slash is deliberate:
  // /reseller itself is the public introduction to the program. /redeem (the customer page) is
  // NOT here: it stays a public, Pixel-free page.
  '/reseller/',
  // The two workspaces (app/terminal and app/free). Each page redirects a
  // signed-out visitor itself; gating here first adds the callbackUrl and
  // puts the check at the edge as well.
  '/terminal',
  '/free',
  // The private monthly offer page: the owner's offer, found by id.
  '/offers/',
  // The remittance agent's own area (Remittance Agent M4b/M4c). /pay/local, where customers pay,
  // is public.
  '/remittance/',
  // The PRO pages (/pro/currency-index and /pro/currency-index/compare).
  // Their layout already requires a session, but a layout cannot see the
  // requested path, so it redirected to a bare /login and the visitor lost
  // their place. Gating here first adds the callbackUrl. The trailing slash
  // is deliberate: it means "children only", so a '/pro' prefix cannot also
  // catch '/pricing'-style siblings such as a future '/promo' or '/products'.
  '/pro/',
];

/**
 * Segment-boundary prefix match: '/free' matches '/free' and '/free/x' but
 * not '/freebies'. A prefix that ends in '/' matches only paths below it.
 */
function matchesPrefix(pathname: string, prefix: string): boolean {
  if (prefix.endsWith('/')) {
    return pathname.startsWith(prefix);
  }
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

// Reseller public pages: the program introduction ('/reseller', PR #614) and, from M6d, the
// Authorized Reseller Directory, the one page under the protected '/reseller/' prefix that a
// signed-out buyer must reach (to check a seller before paying). EXACT paths only:
// '/reseller/directory/x', '/reseller/apply', '/reseller/dashboard' and every other '/reseller/**'
// route stay protected. The read-only JSON twin is listed too; '/api/**' is never under a
// protected prefix, so this is documentation plus a guard against a future '/api' prefix being
// added.
const PUBLIC_EXACT_PATHS = new Set<string>([
  // The public introduction to the program (PR #614), with or without a trailing slash: the
  // protected prefix below ends in '/', so a bare '/reseller/' would otherwise match it.
  '/reseller',
  '/reseller/directory',
  '/api/reseller/directory',
]);

// Ratings and reviews (Stage 2, D16): one partner's reviews page, `/reseller/directory/<handle>`.
// The handle shape only: nothing else below '/reseller/' opens up.
const PUBLIC_REVIEWS_PAGE = /^\/reseller\/directory\/[A-Za-z0-9]{2,12}$/;

function isProtectedPath(pathname: string): boolean {
  const trimmed =
    pathname.length > 1 && pathname.endsWith('/')
      ? pathname.slice(0, -1)
      : pathname;
  if (PUBLIC_EXACT_PATHS.has(trimmed) || PUBLIC_REVIEWS_PAGE.test(trimmed)) {
    return false;
  }
  return PROTECTED_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

// Central CSRF check (Next.js remediation T1-f). The session cookie is shared
// with sibling subdomains of .davintrade.app, so every state-changing request
// to /api/** must come from this site: validateOrigin() compares the Origin
// header (or, without one, Sec-Fetch-Site) with this request's own host.
const CSRF_SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Machine callers authenticated by a signature or a secret, never by the
// session cookie, so a browser's Origin means nothing for them (a webhook
// sender has none, or its own). Exempt a route only when its handler checks
// such a credential: an admin-cookie route called by the admin UI (for
// example /api/admin/system/jobs/*/trigger) belongs under the check. A
// trailing '/' means "children only".
const CSRF_EXEMPT_API_PREFIXES = [
  '/api/webhooks/stripe', // stripe-signature
  '/api/webhooks/dlocal', // x-signature
  '/api/webhooks/riseworks', // x-rise-signature
  '/api/cron/', // Authorization: Bearer CRON_SECRET
];

function isApiPath(pathname: string): boolean {
  const path = pathname.replace(/\/{2,}/g, '/').toLowerCase();
  return path === '/api' || path.startsWith('/api/');
}

/**
 * Whether this request must pass validateOrigin(): a method that can change
 * state, aimed at /api/**, and not a machine caller. The path is judged raw
 * AND percent-decoded, so '/%61pi/alerts' or '//api/alerts' cannot dodge it
 * if the router resolves them to /api/alerts; and only a plain path (no
 * escapes) can be exempt, so no encoded path reaches an exemption. A path
 * that cannot be decoded is checked: strict is the safe side.
 */
function requiresOriginCheck(method: string, pathname: string): boolean {
  if (CSRF_SAFE_METHODS.has(method.toUpperCase())) {
    return false;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true;
  }

  if (!isApiPath(pathname) && !isApiPath(decoded)) {
    return false;
  }

  const isPlainPath = decoded === pathname;
  return !(
    isPlainPath &&
    CSRF_EXEMPT_API_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))
  );
}

/**
 * One-shot `?lang=` setter (Q1). davintrade.com links to unprefixed URLs for
 * languages that have no country prefix here and appends `?lang=`. A supported
 * value is written to the language cookie and the same URL is returned without
 * the parameter, so it never reaches a page, analytics or a cache key. Only the
 * language cookie is set: currency, timezone and a saved choice keep their
 * usual precedence. Returns null (nothing happens) for anything else.
 */
function languageHintRedirect(request: NextRequest): NextResponse | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;

  const language = new URL(request.url).searchParams.get('lang');
  if (!isSupportedLanguage(language)) return null;

  const target = request.nextUrl.clone();
  target.searchParams.delete('lang');
  const response = NextResponse.redirect(target, 307);
  response.cookies.set(LOCALE_COOKIE, language, {
    path: '/',
    maxAge: 31536000,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  return response;
}

/** Whether the path, raw or percent-decoded, is under /api. */
function targetsApi(pathname: string): boolean {
  try {
    return isApiPath(pathname) || isApiPath(decodeURIComponent(pathname));
  } catch {
    return true;
  }
}

interface PagePolicy {
  nonce: string;
  policy: string;
}

/** CODE-11: this request's nonce and the policy that names it. */
function createPagePolicy(): PagePolicy {
  const nonce = generateCspNonce();
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    nonce,
    policy: buildContentSecurityPolicy(nonce, { isProduction }),
  };
}

/**
 * The request headers handed on to the page or route handler. The layout reads
 * the nonce from x-nonce, and Next.js reads it from either CSP header, so
 * whatever the client sent under those three names is deleted first: otherwise
 * it could choose the nonce of its own page.
 *
 * The renderer gets the policy under the same name the browser does, as the
 * Next.js CSP guide does, because Next.js looks there first.
 *
 * An API handler is also told the path and method of its request, which it
 * cannot read otherwise. What the client sent under those names is deleted.
 */
function forwardedRequestHeaders(
  request: NextRequest,
  countryPrefix: string | null,
  targetPathname: string,
  csp: PagePolicy | null
): Headers {
  const headers = new Headers(request.headers);
  headers.delete(NONCE_HEADER);
  headers.delete(CSP_HEADER);
  headers.delete(CSP_REPORT_ONLY_HEADER);
  headers.delete(REQUEST_PATH_HEADER);
  headers.delete(REQUEST_METHOD_HEADER);

  if (targetsApi(targetPathname)) {
    headers.set(REQUEST_PATH_HEADER, targetPathname);
    headers.set(REQUEST_METHOD_HEADER, request.method);
  }
  if (countryPrefix) headers.set(COUNTRY_HEADER, countryPrefix);
  if (csp) {
    headers.set(NONCE_HEADER, csp.nonce);
    headers.set(CSP_HEADER, csp.policy);
  }

  return headers;
}

/**
 * Reseller M2 (design C-05): a pass link may carry `?code=`. Next serialises the
 * requested URL into the rendered page (its RSC payload), so a code in the query
 * would sit in the server-rendered HTML. The fragment never reaches the server:
 * `/redeem?code=X` is answered with a redirect to `/redeem#code=X` (no query), and
 * the browser (`components/reseller/redeem-view.tsx`) reads and clears it. A
 * `next.config.js` redirect cannot do this: Next appends the source query to the
 * destination.
 */
function redeemCodeToFragment(request: NextRequest): NextResponse | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const { pathname, searchParams } = request.nextUrl;
  if (!/^(?:\/[A-Za-z]{2})?\/redeem\/?$/.test(pathname)) return null;
  const code = searchParams.get('code');
  if (!code) return null;
  const target = new URL(pathname, request.url);
  target.search = '';
  target.hash = `code=${encodeURIComponent(code)}`;
  const response = NextResponse.redirect(target, 307);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

/**
 * Records hostile input sent to the API by a signed-in account (order UB-6b). Imported here, inside
 * the catch, so that a fault in it can never take a request down with it.
 */
async function inspectApiRequest(
  request: NextRequest,
  pathname: string,
  event: NextFetchEvent
): Promise<void> {
  try {
    const { inspectPayload } = await import(
      '@/lib/security/user-ban/payload-inspection'
    );
    await inspectPayload(request, pathname, (work) => event.waitUntil(work));
  } catch (error) {
    console.warn(
      '[proxy] request inspection failed:',
      error instanceof Error ? error.name : 'unknown'
    );
  }
}

export async function proxy(
  request: NextRequest,
  event?: NextFetchEvent
): Promise<NextResponse> {
  const { pathname: originalPathname } = request.nextUrl;

  const redeemRedirect = redeemCodeToFragment(request);
  if (redeemRedirect) return redeemRedirect;

  // Session 9-1: country-prefix locale rewrite (ported from codebase 2's
  // proxy.ts), run first so the auth gate below evaluates the TARGET
  // path (e.g. '/th/dashboard' -> '/dashboard'), not the prefixed one.
  const segments = originalPathname.split('/').filter(Boolean);
  const firstSegment = segments[0]?.toLowerCase();
  const countryPrefix = isSupportedCountryPrefix(firstSegment)
    ? firstSegment!
    : null;
  const targetPathname = countryPrefix
    ? '/' + segments.slice(1).join('/')
    : originalPathname;

  // CODE-11: pages only. Judged on the target path, so '/th/api/…' is API too.
  const csp = targetsApi(targetPathname) ? null : createPagePolicy();
  const response = await route(
    request,
    countryPrefix,
    targetPathname,
    forwardedRequestHeaders(request, countryPrefix, targetPathname, csp),
    event
  );
  // Enforced. next.config.js sends its static CSP only where `csp` is null or
  // this file does not run, so a page carries this one and no other.
  if (csp) response.headers.set(CSP_HEADER, csp.policy);

  return response;
}

/** The CSRF check, the language hint and the auth gate, in that order. */
async function route(
  request: NextRequest,
  countryPrefix: string | null,
  targetPathname: string,
  requestHeaders: Headers,
  event: NextFetchEvent | undefined
): Promise<NextResponse> {
  const { pathname: originalPathname } = request.nextUrl;

  // Before the auth gate and OUTSIDE its try/catch: that catch fails open on
  // a token decode error, and a failure here (a refusal, or validateOrigin
  // throwing) must never turn into a pass-through.
  if (
    requiresOriginCheck(request.method, targetPathname) &&
    !(await validateOrigin(request))
  ) {
    return NextResponse.json(
      { error: 'Invalid request origin' },
      { status: 403 }
    );
  }

  if (event && targetsApi(targetPathname)) {
    await inspectApiRequest(request, targetPathname, event);
  }

  // Pages only, and never under a country prefix: the prefix already says which
  // language. Before the auth gate, so a login bounce keeps the language.
  if (!countryPrefix && !targetsApi(originalPathname)) {
    const hinted = languageHintRedirect(request);
    if (hinted) return hinted;
  }

  if (PUBLIC_SETTINGS_PATHS.has(targetPathname)) {
    return finishWithLocale(
      request,
      countryPrefix,
      buildLocaleResponse(
        request,
        countryPrefix,
        targetPathname,
        requestHeaders
      )
    );
  }

  // TA-P3 (plan §5.3.2): the ad landing page only, `/terminal-ads` and `/<cc>/terminal-ads`. A
  // signed-in visitor goes to their own workspace; a browser whose 5-minute preview is used up gets
  // the quota page under the same URL. `/terminal` and `/free` stay on the protected branch below.
  if (isTerminalAdsLanding(targetPathname)) {
    return handleTerminalAdsLanding(
      request,
      countryPrefix,
      targetPathname,
      requestHeaders
    );
  }

  if (isProtectedPath(targetPathname)) {
    try {
      const token = await getToken({
        req: request,
        secret: process.env.NEXTAUTH_SECRET,
        cookieName: SESSION_COOKIE_NAME,
      });

      if (!token) {
        if (
          targetPathname.startsWith('/affiliate/dashboard') ||
          targetPathname.startsWith('/affiliate/settings') ||
          !targetPathname.startsWith('/affiliate')
        ) {
          const loginUrl = new URL('/login', request.url);
          loginUrl.searchParams.set('callbackUrl', originalPathname);
          return finishWithLocale(
            request,
            countryPrefix,
            NextResponse.redirect(loginUrl)
          );
        }
        return finishWithLocale(
          request,
          countryPrefix,
          buildLocaleResponse(
            request,
            countryPrefix,
            targetPathname,
            requestHeaders
          )
        );
      }

      // Role-based Edge Guard: Admin routes
      if (targetPathname.startsWith('/admin') && token.role !== 'ADMIN') {
        const dashboardUrl = new URL('/dashboard', request.url);
        dashboardUrl.searchParams.set('error', 'admin_required');
        return finishWithLocale(
          request,
          countryPrefix,
          NextResponse.redirect(dashboardUrl)
        );
      }

      // Role-based Edge Guard: Admin visiting affiliate routes redirected to
      // Admin Executive Dashboard -- except the affiliate dashboard, which an
      // admin opens read-only via "view as affiliate". Its layout decides:
      // the viewed affiliate, or the picker (lib/affiliate/view-as.ts).
      if (
        targetPathname.startsWith('/affiliate') &&
        !targetPathname.startsWith('/affiliate/dashboard') &&
        token.role === 'ADMIN'
      ) {
        return finishWithLocale(
          request,
          countryPrefix,
          NextResponse.redirect(new URL('/admin', request.url))
        );
      }
    } catch (error) {
      // Fail OPEN, not closed: per-page session checks remain authoritative backstop.
      console.error(
        '[proxy] token decode failed, allowing request through:',
        error
      );
    }
  }

  return finishWithLocale(
    request,
    countryPrefix,
    buildLocaleResponse(request, countryPrefix, targetPathname, requestHeaders)
  );
}

/** `/terminal-ads` itself (a trailing slash too), not `/terminal-ads/preview-used` or other children. */
function isTerminalAdsLanding(targetPathname: string): boolean {
  return (
    targetPathname === '/terminal-ads' || targetPathname === '/terminal-ads/'
  );
}

/**
 * The `/terminal-ads` decision (plan §5.3.2). Order: a VALID session (decoded by `getToken()`, not
 * the bare presence of a cookie, so an expired or forged cookie cannot bounce-loop) redirects to
 * `/terminal`, which sends FREE users on to `/free`; else the `dt_tads_used=1` cookie REWRITES to
 * the quota page (status 200, the URL does not change); else the page is served as before.
 */
async function handleTerminalAdsLanding(
  request: NextRequest,
  countryPrefix: string | null,
  targetPathname: string,
  requestHeaders: Headers
): Promise<NextResponse> {
  let hasSession = false;
  try {
    const token = await getToken({
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
      cookieName: SESSION_COOKIE_NAME,
    });
    hasSession = Boolean(token);
  } catch (error) {
    // Same stance as the auth gate: a decode error is not a reason to break the page. The visitor
    // is treated as signed out (and still hits the quota check below).
    console.error(
      '[proxy] token decode failed on /terminal-ads, treating as signed out:',
      error
    );
  }

  if (hasSession) {
    return finishWithLocale(
      request,
      countryPrefix,
      NextResponse.redirect(new URL('/terminal', request.url))
    );
  }

  if (request.cookies.get(USED_COOKIE_NAME)?.value === USED_COOKIE_VALUE) {
    return finishWithLocale(
      request,
      countryPrefix,
      rewriteTo(request, PREVIEW_USED_PATH, requestHeaders)
    );
  }

  return finishWithLocale(
    request,
    countryPrefix,
    buildLocaleResponse(request, countryPrefix, targetPathname, requestHeaders)
  );
}

/**
 * An internal rewrite to `pathname` (the browser's URL does not change), with the forwarded request
 * headers, so the server render gets the nonce and uses the prefix's language.
 */
function rewriteTo(
  request: NextRequest,
  pathname: string,
  requestHeaders: Headers
): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;

  return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
}

/**
 * Builds the base response for the (non-redirected) fallthrough case: a
 * rewrite to the prefix-stripped path if a country prefix was present (the
 * forwarded headers carry the country header, so app/layout.tsx's server render
 * resolves the same language), or a pass-through otherwise. Both pass the
 * forwarded headers on: see forwardedRequestHeaders().
 */
function buildLocaleResponse(
  request: NextRequest,
  countryPrefix: string | null,
  targetPathname: string,
  requestHeaders: Headers
): NextResponse {
  if (!countryPrefix) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const url = request.nextUrl.clone();
  url.pathname = targetPathname || '/';

  return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
}

/**
 * Converges the locale cookie onto the URL's country prefix on whatever
 * response the auth gate above decided on (redirect, rewrite, or
 * pass-through) so a later visit to a non-prefixed path server-renders in
 * the same language.
 */
function finishWithLocale(
  request: NextRequest,
  countryPrefix: string | null,
  response: NextResponse
): NextResponse {
  if (!countryPrefix) return response;

  const preferences = preferencesForCountryPrefix(countryPrefix);
  if (
    preferences &&
    request.cookies.get(LOCALE_COOKIE)?.value !== preferences.language
  ) {
    response.cookies.set(LOCALE_COOKIE, preferences.language, {
      path: '/',
      maxAge: 31536000,
      sameSite: 'lax',
    });
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, images, logos
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
