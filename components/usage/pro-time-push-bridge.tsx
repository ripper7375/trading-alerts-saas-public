'use client';

/**
 * Opens the realtime socket for the PRO countdown (Phase 3) and passes on the
 * server's "your PRO time may have changed" signal. It renders nothing.
 *
 * It lives in its own component, mounted only for a user on a Reseller-code
 * plan whose push switch is on, so no other user opens a socket or asks for a
 * token, and the countdown hook itself needs no session provider.
 *
 * @module components/usage/pro-time-push-bridge
 */
import { useRealtimeSocket } from '@/hooks/use-realtime-socket';

export function ProTimePushBridge({
  onSignal,
}: {
  onSignal: () => void;
}): null {
  useRealtimeSocket({ onProTimeChanged: onSignal });
  return null;
}
