/**
 * The preview events of `/terminal-ads` as the browser reports them (order TA-T4, plan §6.3/§6.5):
 * one id to the Pixel and to `POST /api/tracking/event`. Without a current Accept, or on an address
 * Meta may not be told, it does nothing. It never throws and is never awaited, so a click navigates
 * at once. Client-safe: no React.
 */
import {
  hasBrowserConsent,
  isReportableAddress,
} from '@/lib/tracking/browser-gate';
import {
  EVENT_ENDPOINT,
  PREVIEW_COMPLETED_STORAGE_KEY,
  buildTrackingContext,
  createTrackingEventId,
  isTrackingEventId,
  type PreviewEngagementKind,
} from '@/lib/tracking/events';

export type PreviewEventName =
  | 'PreviewEngaged'
  | 'PreviewCompleted'
  | 'SignupIntent';

export interface PreviewEventOptions {
  /** Required by the server for `PreviewEngaged`. */
  engagement?: PreviewEngagementKind;
  /** For the Pixel only; the server takes the fields it names. */
  customData?: Record<string, unknown>;
}

type PixelWindow = Window & { fbq?: (...args: unknown[]) => void };

/** One id per preview, so a repeated end is one event for Meta and for the database. */
function completedEventId(): string {
  try {
    const kept = window.sessionStorage.getItem(PREVIEW_COMPLETED_STORAGE_KEY);
    if (isTrackingEventId(kept)) return kept;
    const eventId = createTrackingEventId();
    window.sessionStorage.setItem(PREVIEW_COMPLETED_STORAGE_KEY, eventId);
    return eventId;
  } catch {
    return createTrackingEventId();
  }
}

export function trackPreviewEvent(
  eventName: PreviewEventName,
  { engagement, customData }: PreviewEventOptions = {}
): void {
  try {
    if (!hasBrowserConsent() || !isReportableAddress()) return;
    const eventId =
      eventName === 'PreviewCompleted'
        ? completedEventId()
        : createTrackingEventId();

    (window as PixelWindow).fbq?.('trackCustom', eventName, customData ?? {}, {
      eventID: eventId,
    });
    void fetch(EVENT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId,
        eventName,
        ...(engagement && { engagement }),
        ...buildTrackingContext(),
      }),
      cache: 'no-store',
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // tracking must never break the preview
  }
}
