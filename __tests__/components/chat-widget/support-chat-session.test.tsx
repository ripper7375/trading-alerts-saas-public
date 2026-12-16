/**
 * WS-23 (D-25): `SupportChatProvider` closes the chat socket when the session it
 * was opened for is gone: sign-out, another account, or a 401 from /api/.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SessionContext } from 'next-auth/react';

import {
  SupportChatProvider,
  useSupportChat,
} from '@/components/chat-widget/chat-context';

let mockPathname = '/';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

type Callbacks = {
  onError?: (error: unknown) => void;
  onConnectionChange?: (connected: boolean) => void;
};

let mockCallbacks: Callbacks = {};
let mockAuthenticatedSocket = false;
const mockInitSocket = jest.fn();
const mockDisconnect = jest.fn();

jest.mock('@/lib/socket-client', () => ({
  __esModule: true,
  chatSocketManager: {
    initSocket: (callbacks: Callbacks) => {
      mockCallbacks = callbacks;
      mockInitSocket(callbacks);
      return Promise.resolve(null);
    },
    disconnect: () => mockDisconnect(),
    getStatus: () => ({
      initialized: true,
      connected: true,
      authenticated: mockAuthenticatedSocket,
    }),
    sendMessage: jest.fn(),
  },
}));

type Session = React.ContextType<typeof SessionContext>;

function session(status: string, userId?: string): Session {
  return {
    status,
    data: userId ? { user: { id: userId }, expires: '' } : null,
  } as unknown as Session;
}

function Probe(): React.ReactElement {
  const { openChat, toggleChat, chatError } = useSupportChat();
  return (
    <>
      <button onClick={openChat}>open</button>
      <button onClick={toggleChat}>toggle</button>
      <output>{chatError?.code ?? 'no-error'}</output>
    </>
  );
}

function tree(value: Session): React.ReactElement {
  return (
    <SessionContext.Provider value={value}>
      <SupportChatProvider>
        <Probe />
      </SupportChatProvider>
    </SessionContext.Provider>
  );
}

const originalFetch = window.fetch;
let network: jest.Mock;

beforeEach(() => {
  mockPathname = '/';
  mockCallbacks = {};
  mockAuthenticatedSocket = false;
  mockInitSocket.mockClear();
  mockDisconnect.mockClear();
  network = jest.fn(async () => new Response('{}', { status: 200 }));
  window.fetch = network as unknown as typeof fetch;
});

afterAll(() => {
  window.fetch = originalFetch;
});

async function answer401(url: string, error: string): Promise<void> {
  network.mockResolvedValueOnce(
    new Response(JSON.stringify({ error }), { status: 401 })
  );
  await act(async () => {
    await window.fetch(url);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('SupportChatProvider and the session', () => {
  it('closes the socket when the session ends', () => {
    const view = render(tree(session('authenticated', 'user-1')));
    expect(mockDisconnect).not.toHaveBeenCalled();

    view.rerender(tree(session('unauthenticated')));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);

    view.rerender(tree(session('unauthenticated')));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('closes the socket when another account takes over', () => {
    const view = render(tree(session('authenticated', 'user-1')));

    view.rerender(tree(session('authenticated', 'user-2')));

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('sees an account change through a loading pause', () => {
    const view = render(tree(session('authenticated', 'user-1')));
    view.rerender(tree(session('loading')));
    expect(mockDisconnect).not.toHaveBeenCalled();

    view.rerender(tree(session('unauthenticated')));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('keeps the socket while the same session reloads', () => {
    const view = render(tree(session('authenticated', 'user-1')));
    view.rerender(tree(session('loading')));
    view.rerender(tree(session('authenticated', 'user-1')));

    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it('leaves the socket of a visitor alone', () => {
    const view = render(tree(session('loading')));
    view.rerender(tree(session('unauthenticated')));
    view.rerender(tree(session('authenticated', 'user-1')));

    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it('closes the socket when the provider unmounts', () => {
    const view = render(tree(session('authenticated', 'user-1')));

    view.unmount();

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('renders and unmounts without a SessionProvider, closing nothing', () => {
    const view = render(
      <SupportChatProvider>
        <Probe />
      </SupportChatProvider>
    );
    view.unmount();

    expect(mockInitSocket).toHaveBeenCalledTimes(1);
    expect(mockDisconnect).not.toHaveBeenCalled();
  });
});

describe('SupportChatProvider and a 401 from /api/', () => {
  it('closes the socket of a signed-in page', async () => {
    render(tree(session('authenticated', 'user-1')));

    await answer401('/api/alerts', 'SESSION_REVOKED');

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('closes an authenticated socket even before the session state is known', async () => {
    mockAuthenticatedSocket = true;
    render(tree(session('loading')));

    await answer401('/api/alerts', 'Unauthorized');

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it('keeps the guest socket of a visitor', async () => {
    render(tree(session('unauthenticated')));

    await answer401('/api/alerts', 'Unauthorized');

    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it('keeps a healthy socket through the NO_REFRESH_TOKEN probe', async () => {
    mockAuthenticatedSocket = true;
    render(tree(session('authenticated', 'user-1')));

    await answer401('/api/auth/token-refresh', 'NO_REFRESH_TOKEN');

    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it('stops watching fetch when it unmounts', () => {
    const view = render(tree(session('unauthenticated')));
    expect(window.fetch).not.toBe(network);

    view.unmount();

    expect(window.fetch).toBe(network);
  });
});

describe('SupportChatProvider and reconnecting on demand', () => {
  it.each(['open', 'toggle'])(
    'asks the manager to connect again on %s, with its callbacks',
    (button) => {
      render(tree(session('authenticated', 'user-1')));
      mockInitSocket.mockClear();

      fireEvent.click(screen.getByText(button));

      expect(mockInitSocket).toHaveBeenCalledTimes(1);
      expect(mockInitSocket.mock.calls[0][0]).toEqual(mockCallbacks);
      expect(typeof mockCallbacks.onError).toBe('function');
    }
  );

  it('does not connect from the ad route', () => {
    mockPathname = '/terminal-ads';
    render(tree(session('unauthenticated')));

    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('toggle'));

    expect(mockInitSocket).not.toHaveBeenCalled();
  });

  it('clears the expiry error once the socket is back, and only that one', () => {
    render(tree(session('authenticated', 'user-1')));

    act(() => mockCallbacks.onError?.({ code: 'UNAUTHORIZED', message: '' }));
    act(() => mockCallbacks.onConnectionChange?.(false));
    expect(screen.getByRole('status').textContent).toBe('UNAUTHORIZED');
    act(() => mockCallbacks.onConnectionChange?.(true));
    expect(screen.getByRole('status').textContent).toBe('no-error');

    act(() => mockCallbacks.onError?.({ code: 'QUOTA_EXCEEDED', message: '' }));
    act(() => mockCallbacks.onConnectionChange?.(true));
    expect(screen.getByRole('status').textContent).toBe('QUOTA_EXCEEDED');
  });
});
