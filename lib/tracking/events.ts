/**
 * Tracking helpers shared by the browser and the routes (order TA-T3, plan §6.3-§6.5). Client-safe:
 * no `server-only` import and no React.
 *
 * Before a choice, campaign parameters wait in `sessionStorage` and nowhere else: no cookie, no
 * request. Reject or withdrawal clears them (Option A) and Meta's two cookies (F-9).
 */

/**
 * The names davintrade.app sends. `HighIntentVisitor` is the one `record_event_v1` does not take: the
 * database mints it and the server only forwards it to Meta.
 */
export const TRACKABLE_EVENTS = [
  'ViewContent',
  'PreviewEngaged',
  'PreviewCompleted',
  'SignupIntent',
  'CompleteRegistration',
  'StartTrial',
  'HighIntentVisitor',
] as const;

export type TrackableEventName = (typeof TRACKABLE_EVENTS)[number];

/**
 * What a browser may report to `POST /api/tracking/event`. `HighIntentVisitor`,
 * `CompleteRegistration`, `StartTrial` and `Subscribe` are server facts and are never accepted from
 * it.
 */
export const CLIENT_EVENT_NAMES = [
  'ViewContent',
  'PreviewEngaged',
  'PreviewCompleted',
  'SignupIntent',
] as const satisfies readonly TrackableEventName[];

export type ClientEventName = (typeof CLIENT_EVENT_NAMES)[number];

export const EVENT_ENDPOINT = '/api/tracking/event';
export const IDENTIFY_ENDPOINT = '/api/tracking/identify';

/** What a `PreviewEngaged` was: a question to the guide, or a preview sheet. */
export const PREVIEW_ENGAGEMENT_KINDS = ['chat', 'sheet'] as const;

export type PreviewEngagementKind = (typeof PREVIEW_ENGAGEMENT_KINDS)[number];

export function isPreviewEngagementKind(
  value: unknown
): value is PreviewEngagementKind {
  return (PREVIEW_ENGAGEMENT_KINDS as readonly unknown[]).includes(value);
}

export const ATTRIBUTION_STORAGE_KEY = 'dt_attribution';
/** The `PreviewCompleted` id of this tab, written only after Accept. */
export const PREVIEW_COMPLETED_STORAGE_KEY = 'dt_preview_completed';

export const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
] as const;

/** The column limits of the SQL contract. */
export const FIELD_LIMITS = {
  utm: 256,
  fbclid: 512,
  fbp: 256,
  fbc: 640,
  path: 512,
  locale: 35,
} as const;

export type Attribution = {
  [key in (typeof UTM_KEYS)[number]]?: string;
} & {
  fbclid?: string;
  /** When this browser first saw `fbclid`; part of the `fbc` value Meta expects. */
  fbclidAt?: number;
};

export type TrackingContext = Omit<Attribution, 'fbclidAt'> & {
  path: string;
  landingPath: string;
  locale: string;
  fbp?: string;
  fbc?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether `value` can be a client event id. Server ids (`CompleteRegistration:<hash>`) are not
 * UUIDs, so a browser cannot take one.
 */
export function isTrackingEventId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** UUIDv7 (plan §6.5): 48 bits of time, then random. */
export function createTrackingEventId(now: number = Date.now()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let time = now;
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes[6] = 0x70 | (bytes[6]! & 0x0f);
  bytes[8] = 0x80 | (bytes[8]! & 0x3f);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    ''
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The first page of this page load. In memory only: sessionStorage holds campaign parameters. */
let landingPath: string | null = null;

export function readAttribution(): Attribution {
  try {
    const raw = window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return typeof value === 'object' && value !== null
      ? (value as Attribution)
      : {};
  } catch {
    return {};
  }
}

/** Keeps the campaign parameters of `search`; a URL without any leaves what is already kept. */
export function captureAttribution(
  search: string,
  now: number = Date.now()
): void {
  if (typeof window === 'undefined') return;
  landingPath ??= window.location.pathname;

  const params = new URLSearchParams(search);
  const found: Attribution = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.slice(0, FIELD_LIMITS.utm);
    if (value) found[key] = value;
  }
  const fbclid = params.get('fbclid')?.slice(0, FIELD_LIMITS.fbclid);
  if (fbclid) found.fbclid = fbclid;
  if (Object.keys(found).length === 0) return;

  const kept = readAttribution();
  if (fbclid) {
    found.fbclidAt = kept.fbclid === fbclid ? (kept.fbclidAt ?? now) : now;
  } else if (kept.fbclid) {
    found.fbclid = kept.fbclid;
    found.fbclidAt = kept.fbclidAt;
  }
  try {
    window.sessionStorage.setItem(
      ATTRIBUTION_STORAGE_KEY,
      JSON.stringify(found)
    );
  } catch {
    // storage refused (private mode): the campaign is simply not attributed
  }
}

export function clearAttribution(): void {
  try {
    window.sessionStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
    window.sessionStorage.removeItem(PREVIEW_COMPLETED_STORAGE_KEY);
  } catch {
    // nothing was stored if storage is refused
  }
}

const META_COOKIES = ['_fbp', '_fbc'] as const;

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const prefix = `${name}=`;
  const found = document.cookie
    .split('; ')
    .find((part) => part.startsWith(prefix));
  return found?.slice(prefix.length) || undefined;
}

export function getFbpCookie(): string | undefined {
  return readCookie('_fbp');
}

export function getFbcCookie(): string | undefined {
  return readCookie('_fbc');
}

/** Meta sets its cookies on the parent domain, so every level of the host name is cleared. */
export function clearMetaCookies(): void {
  if (typeof document === 'undefined') return;
  const labels = window.location.hostname.split('.');
  const domains = [''];
  for (let i = 0; i < labels.length - 1; i += 1) {
    domains.push(labels.slice(i).join('.'));
  }
  for (const name of META_COOKIES) {
    for (const domain of domains) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
    }
  }
}

/** What a consented request tells the server about this page and the campaign that led here. */
export function buildTrackingContext(): TrackingContext {
  const { fbclidAt, ...campaign } = readAttribution();
  const path = window.location.pathname.slice(0, FIELD_LIMITS.path);
  const context: TrackingContext = {
    ...campaign,
    path,
    landingPath: (landingPath ?? path).slice(0, FIELD_LIMITS.path),
    locale: (document.documentElement.lang || 'en-US').slice(
      0,
      FIELD_LIMITS.locale
    ),
  };
  const fbp = getFbpCookie();
  const fbc =
    getFbcCookie() ??
    (campaign.fbclid && fbclidAt
      ? `fb.1.${fbclidAt}.${campaign.fbclid}`
      : undefined);
  if (fbp) context.fbp = fbp.slice(0, FIELD_LIMITS.fbp);
  if (fbc) context.fbc = fbc.slice(0, FIELD_LIMITS.fbc);
  return context;
}
