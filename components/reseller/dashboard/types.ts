import type {
  PortalClaimDto,
  PortalCodeDto,
  PortalSettlementDto,
  PortalVideoDto,
  ResellerDashboardDto,
} from '@/lib/reseller/portal-ops';

/** Present only while the YouTube feature is on (View Bonus v2 M3). */
export interface YouTubeConnectionStatus {
  connected: boolean;
  channelTitle: string | null;
}
export type DashboardData = ResellerDashboardDto & {
  youtube?: YouTubeConnectionStatus;
  /** Present while the monthly Wise payout is on and the reseller is paid through Wise. */
  wisePayout?: { enabled: true };
};
export type PortalCode = PortalCodeDto;
export type PortalVideo = PortalVideoDto;
export type PortalClaim = PortalClaimDto;
export type PortalSettlement = PortalSettlementDto;

/** The answer of a portal write: parsed JSON plus the HTTP status. */
export interface PortalReply<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T & { code?: string; error?: string };
}

/** POST JSON (or multipart when `body` is a FormData) to a portal route; never throws on HTTP errors. */
export async function portalPost<T = Record<string, unknown>>(
  url: string,
  body: unknown
): Promise<PortalReply<T>> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  try {
    const response = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: isForm ? undefined : { 'Content-Type': 'application/json' },
      body: isForm ? (body as FormData) : JSON.stringify(body),
    });
    const data = (await response
      .json()
      .catch(() => ({}))) as PortalReply<T>['data'];
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: {} as PortalReply<T>['data'] };
  }
}

/** USD exactly as charged (no FX conversion: the card payment is in dollars). */
export function formatUsd(value: string | number): string {
  const amount = typeof value === 'number' ? value : Number(value);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(Number.isFinite(amount) ? amount : 0);
}

/** `a` * `count`, in whole cents, as dollars: the total shown before paying (the server recomputes it). */
export function totalUsd(unit: string, count: number): number {
  return (Math.round(Number(unit) * 100) * count) / 100;
}
