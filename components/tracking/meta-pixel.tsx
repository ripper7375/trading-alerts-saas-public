'use client';

/**
 * The browser half of tracking (order TA-T3, plan §6.3/§6.4). Renders nothing.
 *
 * Until marketing consent is current, no Meta script, no `fbq` and no tracking request exist; only
 * campaign parameters wait in `sessionStorage`. After Accept it loads the Pixel, reports a PageView
 * per page to Meta only (plan §6.1, website audiences), reports ViewContent on `/terminal-ads` to
 * Meta and to the server under one event id, and tells the server once that a signed-in visitor is
 * this one. Withdrawal revokes the Pixel and clears its cookies.
 *
 * The Pixel's own collection is switched off (`autoConfig`, history PageViews): it sends only what
 * is tracked here and by the preview (`lib/tracking/preview-tracking.ts`, TA-T4). It is neither
 * loaded nor called on an address that `isPixelSafeUrl` refuses, nor in a document reached from one
 * (the referrer is sent too).
 */

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';

import { useConsent } from '@/components/consent/consent-provider';
import { isTerminalAdsPath } from '@/lib/consent/paths';
import {
  cookieWithdrawn,
  isReportableAddress,
} from '@/lib/tracking/browser-gate';
import {
  EVENT_ENDPOINT,
  IDENTIFY_ENDPOINT,
  buildTrackingContext,
  captureAttribution,
  clearAttribution,
  clearMetaCookies,
  createTrackingEventId,
} from '@/lib/tracking/events';

const PIXEL_SRC = 'https://connect.facebook.net/en_US/fbevents.js';

/** Which account this tab has already identified. */
const IDENTIFIED_KEY = 'dt_identified';

type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState: boolean;
};

type PixelWindow = Window & { fbq?: Fbq; _fbq?: Fbq };

function configuredPixelId(): string | null {
  const id = process.env['NEXT_PUBLIC_META_PIXEL_ID']?.trim();
  return id && /^\d{5,20}$/.test(id) ? id : null;
}

/** Meta's loader, written out: the queue it expects, then the script. Once per page load. */
function loadPixel(id: string): Fbq {
  const target = window as PixelWindow;
  if (target.fbq) return target.fbq;

  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  }) as Fbq;
  fbq.queue = [];
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.disablePushState = true;
  target.fbq = fbq;
  target._fbq = fbq;

  const script = document.createElement('script');
  script.async = true;
  script.src = PIXEL_SRC;
  document.head.appendChild(script);

  fbq('set', 'autoConfig', false, id);
  fbq('init', id);
  return fbq;
}

/** Until the library loads, queued events take whatever address is current when it does. */
function dropQueuedEvents(): void {
  const { fbq } = window as PixelWindow;
  if (fbq && !fbq.callMethod) {
    fbq.queue = fbq.queue.filter(
      (call) => call[0] !== 'track' && call[0] !== 'trackCustom'
    );
  }
}

function identified(): string | null {
  try {
    return window.sessionStorage.getItem(IDENTIFIED_KEY);
  } catch {
    return null;
  }
}

function setIdentified(userId: string | null): void {
  try {
    if (userId) window.sessionStorage.setItem(IDENTIFIED_KEY, userId);
    else window.sessionStorage.removeItem(IDENTIFIED_KEY);
  } catch {
    // storage refused: the server dedupes a repeat
  }
}

async function send(url: string, body: object): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

function isViewContentPath(pathname: string): boolean {
  // the quota screen is not the content
  return isTerminalAdsPath(pathname) && !pathname.endsWith('/preview-used');
}

export function MetaPixelTracker(): null {
  const { hasDecided, isMarketingAllowed } = useConsent();
  const pathname = usePathname() ?? '/';
  const session = useSession();
  const userId =
    session?.status === 'authenticated' ? session.data?.user?.id : undefined;

  const wasAllowed = useRef(false);
  const revoked = useRef(false);
  const viewed = useRef<string | null>(null);
  const paged = useRef<string | null>(null);
  const rejected = hasDecided && !isMarketingAllowed;

  // must stay the first effect: the ones below read what it captures
  useEffect(() => {
    if (rejected) {
      clearAttribution();
      clearMetaCookies();
    } else {
      captureAttribution(window.location.search);
    }
  }, [rejected, pathname]);

  useEffect(() => {
    if (!isMarketingAllowed) {
      if (wasAllowed.current) {
        wasAllowed.current = false;
        viewed.current = null;
        paged.current = null;
        const { fbq } = window as PixelWindow;
        if (fbq) {
          fbq('consent', 'revoke');
          revoked.current = true;
        }
        clearMetaCookies();
        setIdentified(null);
      }
      return;
    }
    wasAllowed.current = true;
    if (!isViewContentPath(pathname)) viewed.current = null;
    const reportable = isReportableAddress();
    if (!reportable) {
      paged.current = null;
      dropQueuedEvents();
    }
    if (cookieWithdrawn()) return;

    const pixelId = configuredPixelId();
    const fbq = reportable && pixelId ? loadPixel(pixelId) : null;
    if (fbq && revoked.current) {
      fbq('consent', 'grant');
      revoked.current = false;
    }
    // browser only: the marketing database records funnel events, not page views
    if (fbq && paged.current !== pathname) {
      paged.current = pathname;
      fbq('track', 'PageView');
    }

    if (isViewContentPath(pathname) && viewed.current !== pathname) {
      viewed.current = pathname;
      const eventId = createTrackingEventId();
      fbq?.('track', 'ViewContent', {}, { eventID: eventId });
      void send(EVENT_ENDPOINT, {
        eventId,
        eventName: 'ViewContent',
        ...buildTrackingContext(),
      });
    }
  }, [isMarketingAllowed, pathname]);

  useEffect(() => {
    if (!isMarketingAllowed || !userId || cookieWithdrawn()) return;
    if (identified() === userId) return;
    setIdentified(userId);
    void send(IDENTIFY_ENDPOINT, buildTrackingContext()).then((ok) => {
      if (!ok) setIdentified(null);
    });
  }, [isMarketingAllowed, userId]);

  return null;
}
