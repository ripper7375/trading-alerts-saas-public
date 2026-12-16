/**
 * @jest-environment node
 */
/**
 * WS-23 (D-25): an authenticated chat socket lives 15 minutes at most
 * (infra/contabo-chat-stack/apps/server/src/session-lifetime.ts). The module is
 * side-effect-free, so it is imported here as it is.
 */
import {
  AUTHENTICATED_SOCKET_MAX_LIFETIME_MS,
  capAuthenticatedSocketLifetime,
} from '../../../infra/contabo-chat-stack/apps/server/src/session-lifetime';

function fakeSocket() {
  const listeners: Array<() => void> = [];
  return {
    emit: jest.fn(),
    disconnect: jest.fn(),
    on: jest.fn((event: string, listener: () => void) => {
      if (event === 'disconnect') listeners.push(listener);
    }),
    /** what Socket.IO does when the connection goes away */
    close: () => listeners.forEach((listener) => listener()),
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('capAuthenticatedSocketLifetime', () => {
  it('is 15 minutes', () => {
    expect(AUTHENTICATED_SOCKET_MAX_LIFETIME_MS).toBe(900_000);
  });

  it.each(['FREE', 'PRO'] as const)(
    'tells a %s socket and closes it at 15 minutes, not before',
    (tier) => {
      const socket = fakeSocket();
      capAuthenticatedSocketLifetime(socket, tier);

      jest.advanceTimersByTime(899_999);
      expect(socket.emit).not.toHaveBeenCalled();
      expect(socket.disconnect).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1);
      expect(socket.emit).toHaveBeenCalledTimes(1);
      expect(socket.emit).toHaveBeenCalledWith('chat_error', {
        code: 'UNAUTHORIZED',
        message: 'Your session expired. Please reconnect or sign in again.',
      });
      expect(socket.disconnect).toHaveBeenCalledTimes(1);
      expect(socket.disconnect).toHaveBeenCalledWith(true);
      expect(socket.emit.mock.invocationCallOrder[0]).toBeLessThan(
        socket.disconnect.mock.invocationCallOrder[0]!
      );
    }
  );

  it('sets no timer for a guest', () => {
    const socket = fakeSocket();
    capAuthenticatedSocketLifetime(socket, 'GUEST');

    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it('clears the timer when the socket disconnects early', () => {
    const socket = fakeSocket();
    capAuthenticatedSocketLifetime(socket, 'PRO');
    expect(jest.getTimerCount()).toBe(1);

    socket.close();

    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(AUTHENTICATED_SOCKET_MAX_LIFETIME_MS);
    expect(socket.emit).not.toHaveBeenCalled();
    expect(socket.disconnect).not.toHaveBeenCalled();
  });
});
