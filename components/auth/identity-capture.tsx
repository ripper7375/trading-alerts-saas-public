'use client';

/**
 * Sends the browser digest to `/api/auth/device` once a sign-up or sign-in page is up. Draws
 * nothing, and a failure is ignored: the page works the same without it.
 */

import { useEffect } from 'react';

import { deviceTraitsDigest } from '@/lib/sample-code/device-traits-client';

async function send(): Promise<void> {
  try {
    const digest = await deviceTraitsDigest();
    await fetch('/api/auth/device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(digest ? { digest } : {}),
      // A social sign-in can leave the page before the answer arrives.
      keepalive: true,
    });
  } catch {
    // nothing to tell the person
  }
}

export function IdentityCapture(): null {
  useEffect(() => {
    void send();
  }, []);
  return null;
}
