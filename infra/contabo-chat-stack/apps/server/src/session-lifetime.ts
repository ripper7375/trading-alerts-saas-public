/**
 * How long an authenticated chat socket may live (WS-23, D-25).
 *
 * The handshake token is checked once, when the socket opens, so a session
 * revoked later would keep its chat quota for as long as the socket stayed up.
 * Closing the socket after 15 minutes makes the client ask the BFF for a new
 * token, which a revoked session does not get. Side-effect-free, so tests can
 * import it as it is.
 */

import type { ChatErrorPayload, UserTier } from './types';

export const AUTHENTICATED_SOCKET_MAX_LIFETIME_MS = 15 * 60 * 1000;

/** The part of a Socket.IO `Socket` that the cap uses. */
export interface ExpirableSocket {
  emit(event: 'chat_error', payload: ChatErrorPayload): unknown;
  disconnect(close?: boolean): unknown;
  on(event: 'disconnect', listener: () => void): unknown;
}

/**
 * Tells an authenticated socket that its session expired and closes it once the
 * lifetime is up. Guests have no session, and are limited per IP instead.
 */
export function capAuthenticatedSocketLifetime(
  socket: ExpirableSocket,
  tier: UserTier
): void {
  if (tier === 'GUEST') return;

  const timer = setTimeout(() => {
    socket.emit('chat_error', {
      code: 'UNAUTHORIZED',
      message: 'Your session expired. Please reconnect or sign in again.',
    });
    socket.disconnect(true);
  }, AUTHENTICATED_SOCKET_MAX_LIFETIME_MS);

  socket.on('disconnect', () => clearTimeout(timer));
}
