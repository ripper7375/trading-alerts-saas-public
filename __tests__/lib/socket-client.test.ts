/**
 * lib/socket-client.ts tests (Session 14-2, Decision 2). Wire contract frozen
 * at Session 14-0, proven live at Session 14-1.
 */

let capturedHandlers: Record<string, (...args: unknown[]) => void>;
const mockEmit = jest.fn();

function makeFakeSocket() {
  capturedHandlers = {};
  return {
    on: jest.fn((event: string, handler: (...args: unknown[]) => void) => {
      capturedHandlers[event] = handler;
    }),
    emit: mockEmit,
  };
}

const mockIo = jest.fn();
jest.mock('socket.io-client', () => ({
  io: (...args: unknown[]) => mockIo(...args),
}));

/**
 * What socket.io-client does each time a transport opens (Socket#onopen): an
 * `auth` function is asked for the payload, anything else is sent as it is.
 * The returned array fills with the CONNECT payloads sent for that opening.
 */
function openTransport(ioCall = 0): unknown[] {
  const sent: unknown[] = [];
  const { auth } = mockIo.mock.calls[ioCall][1];
  if (typeof auth === 'function') auth((data: unknown) => sent.push(data));
  else sent.push(auth);
  return sent;
}

const originalFetch = global.fetch;
const originalEnv = process.env;

describe('chatSocketManager — offline / unconfigured', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = { ...originalEnv, NEXT_PUBLIC_SOCKET_CHAT_URL: '' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('sendMessage() degrades to the canned fallback generator when never connected', async () => {
    const { chatSocketManager } = await import('@/lib/socket-client');
    const onFallbackReply = jest.fn();

    const userMsg = chatSocketManager.sendMessage(
      'I have a question about PRO subscription',
      'PRO Subscription',
      onFallbackReply
    );

    expect(userMsg.sender).toBe('user');
    expect(mockEmit).not.toHaveBeenCalled();

    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(onFallbackReply).toHaveBeenCalledTimes(1);
    const reply = onFallbackReply.mock.calls[0][0];
    expect(reply.sender).toBe('bot');
    expect(reply.text).toBe(
      'PRO adds the multi-timeframe overlay and up to 100 price alerts. See the Pricing page.'
    );
  }, 10000);

  it('initSocket() no-ops and never calls io() when NEXT_PUBLIC_SOCKET_CHAT_URL is unset', async () => {
    const { chatSocketManager } = await import('@/lib/socket-client');
    const socket = await chatSocketManager.initSocket();

    expect(socket).toBeNull();
    expect(mockIo).not.toHaveBeenCalled();
  });
});

describe('chatSocketManager — connected', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_SOCKET_CHAT_URL: 'https://chat-api.davintrade.app',
    };
    mockIo.mockImplementation(() => makeFakeSocket());
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        token: 'signed-jwt',
        url: 'https://chat-api.davintrade.app',
      }),
    }) as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  it('fetches /api/chat/token before connecting and passes it in the auth payload', async () => {
    const { chatSocketManager } = await import('@/lib/socket-client');
    await chatSocketManager.initSocket();

    expect(global.fetch).toHaveBeenCalledWith('/api/chat/token');
    expect(mockIo).toHaveBeenCalledWith(
      'https://chat-api.davintrade.app',
      expect.objectContaining({
        transports: ['websocket', 'polling'],
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
      })
    );
    expect(openTransport()).toEqual([{ token: 'signed-jwt' }]);
  });

  it('registers listeners for connect/disconnect/support_message/bot_typing/chat_error and forwards them to callbacks', async () => {
    const { chatSocketManager } = await import('@/lib/socket-client');
    const onMessage = jest.fn();
    const onTyping = jest.fn();
    const onError = jest.fn();
    const onConnectionChange = jest.fn();

    await chatSocketManager.initSocket({
      onMessage,
      onTyping,
      onError,
      onConnectionChange,
    });

    expect(Object.keys(capturedHandlers).sort()).toEqual(
      [
        'bot_typing',
        'chat_error',
        'connect',
        'disconnect',
        'support_message',
      ].sort()
    );

    capturedHandlers['connect']();
    expect(onConnectionChange).toHaveBeenCalledWith(true);

    capturedHandlers['bot_typing']({ isTyping: true });
    expect(onTyping).toHaveBeenCalledWith(true);

    capturedHandlers['support_message']({
      id: 'bot-1',
      sender: 'bot',
      text: 'Hi there',
      timestamp: '2026-08-30T00:00:00.000Z',
    });
    expect(onMessage).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bot-1', text: 'Hi there' })
    );

    capturedHandlers['chat_error']({
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Guest message limit reached',
    });
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'RATE_LIMIT_EXCEEDED' })
    );
  });

  it('sendMessage() emits client_message without a client-asserted sender field once connected', async () => {
    const { chatSocketManager } = await import('@/lib/socket-client');
    await chatSocketManager.initSocket();
    capturedHandlers['connect']();

    chatSocketManager.sendMessage('How much is PRO?', 'PRO Subscription');

    expect(mockEmit).toHaveBeenCalledTimes(1);
    const [event, payload] = mockEmit.mock.calls[0];
    expect(event).toBe('client_message');
    expect(payload).not.toHaveProperty('sender');
    expect(payload).toEqual(
      expect.objectContaining({
        text: 'How much is PRO?',
        topic: 'PRO Subscription',
      })
    );
    expect(typeof payload.id).toBe('string');
    expect(typeof payload.timestamp).toBe('string');
  });
});

/**
 * WS-23 (D-25): the socket is closed when the session ends, and re-opened only by
 * a user action, always with a fresh handshake token.
 */
interface SessionSocket {
  handlers: Record<string, (...args: unknown[]) => void>;
  on: jest.Mock;
  emit: jest.Mock;
  removeAllListeners: jest.Mock;
  disconnect: jest.Mock;
  active: boolean;
}

describe('chatSocketManager — session end (WS-23)', () => {
  let sockets: SessionSocket[];
  let tokens: Array<string | null>;
  let fetchMock: jest.Mock;

  function sessionSocket(): SessionSocket {
    const socket: SessionSocket = {
      handlers: {},
      on: jest.fn(),
      emit: jest.fn(),
      removeAllListeners: jest.fn(),
      disconnect: jest.fn(),
      active: true,
    };
    socket.on.mockImplementation(
      (event: string, handler: (...args: unknown[]) => void) => {
        socket.handlers[event] = handler;
      }
    );
    socket.removeAllListeners.mockImplementation(() => {
      socket.handlers = {};
    });
    return socket;
  }

  const tokenResponse = (token: string | null) => ({
    ok: true,
    json: async () => ({ token }),
  });

  // microtasks only, so it works under fake timers too
  const flush = async () => {
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  };

  const callbacks = () => ({
    onMessage: jest.fn(),
    onTyping: jest.fn(),
    onError: jest.fn(),
    onConnectionChange: jest.fn(),
  });

  async function load() {
    const { chatSocketManager } = await import('@/lib/socket-client');
    return chatSocketManager;
  }

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_SOCKET_CHAT_URL: 'https://chat-api.davintrade.app',
    };
    sockets = [];
    tokens = ['token-1', 'token-2', 'token-3'];
    mockIo.mockImplementation(() => {
      const socket = sessionSocket();
      sockets.push(socket);
      return socket;
    });
    fetchMock = jest.fn(async () => tokenResponse(tokens.shift() ?? null));
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  afterAll(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  it('disconnect() closes the open socket and reports the manager as idle', async () => {
    const manager = await load();
    const spies = callbacks();
    await manager.initSocket(spies);
    sockets[0]!.handlers['connect']!();
    expect(manager.getStatus()).toEqual({
      initialized: true,
      connected: true,
      authenticated: true,
    });
    spies.onConnectionChange.mockClear();

    manager.disconnect();

    expect(sockets[0]!.removeAllListeners).toHaveBeenCalled();
    expect(sockets[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(
      sockets[0]!.removeAllListeners.mock.invocationCallOrder[0]
    ).toBeLessThan(sockets[0]!.disconnect.mock.invocationCallOrder[0]!);
    expect(spies.onConnectionChange).toHaveBeenCalledWith(false);
    expect(spies.onTyping).toHaveBeenCalledWith(false);
    expect(manager.getStatus()).toEqual({
      initialized: false,
      connected: false,
      authenticated: false,
    });
  });

  it('a guest socket is not an authenticated one', async () => {
    tokens = [null];
    const manager = await load();
    await manager.initSocket(callbacks());

    expect(manager.getStatus()).toEqual({
      initialized: true,
      connected: false,
      authenticated: false,
    });
  });

  it('opens no socket when disconnect() lands before the token fetch settles', async () => {
    let answer!: (value: unknown) => void;
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve))
    );
    const manager = await load();
    const pending = manager.initSocket(callbacks());

    manager.disconnect();
    answer(tokenResponse('stale-token'));

    await expect(pending).resolves.toBeNull();
    expect(mockIo).not.toHaveBeenCalled();
    expect(manager.getStatus().authenticated).toBe(false);
  });

  it('only the newer connection opens when a stale token fetch settles last', async () => {
    let answerStale!: (value: unknown) => void;
    fetchMock.mockImplementationOnce(
      () => new Promise((resolve) => (answerStale = resolve))
    );
    const manager = await load();
    const stale = manager.initSocket(callbacks());
    manager.disconnect();
    await manager.initSocket();
    answerStale(tokenResponse('stale-token'));
    await stale;

    expect(mockIo).toHaveBeenCalledTimes(1);
    expect(openTransport()).toEqual([{ token: 'token-1' }]);
  });

  it('initSocket() after disconnect() reconnects with a fresh token and the saved callbacks', async () => {
    const manager = await load();
    const spies = callbacks();
    await manager.initSocket(spies);
    manager.disconnect();

    await manager.initSocket();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(openTransport(1)).toEqual([{ token: 'token-2' }]);
    sockets[1]!.handlers['support_message']!({ id: 'bot-2' });
    expect(spies.onMessage).toHaveBeenCalledWith({ id: 'bot-2' });
  });

  it('forwards events to the latest callbacks when initSocket() is called again', async () => {
    const manager = await load();
    const first = callbacks();
    const second = callbacks();
    await manager.initSocket(first);
    await manager.initSocket(second);

    sockets[0]!.handlers['support_message']!({ id: 'bot-3' });

    expect(mockIo).toHaveBeenCalledTimes(1);
    expect(second.onMessage).toHaveBeenCalledWith({ id: 'bot-3' });
    expect(first.onMessage).not.toHaveBeenCalled();
  });

  it('sendMessage() after disconnect() reconnects and delivers that message once connected', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());
    manager.disconnect();
    const onFallbackReply = jest.fn();

    jest.useFakeTimers();
    const sent = manager.sendMessage(
      'Still there?',
      'Billing',
      onFallbackReply
    );
    await flush();

    expect(mockIo).toHaveBeenCalledTimes(2);
    expect(sockets[1]!.emit).not.toHaveBeenCalled();
    sockets[1]!.handlers['connect']!();

    expect(sockets[1]!.emit).toHaveBeenCalledTimes(1);
    expect(sockets[1]!.emit).toHaveBeenCalledWith('client_message', {
      id: sent.id,
      text: 'Still there?',
      topic: 'Billing',
      timestamp: sent.timestamp,
    });
    jest.advanceTimersByTime(5000);
    expect(onFallbackReply).not.toHaveBeenCalled();

    // the queue is emptied: a later reconnect of the same socket sends nothing again
    sockets[1]!.handlers['connect']!();
    expect(sockets[1]!.emit).toHaveBeenCalledTimes(1);
  });

  it('never carries a queued message over to the next session', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());
    manager.disconnect();
    manager.sendMessage('private question of the first account');
    await flush();

    manager.disconnect();
    await manager.initSocket();
    sockets[sockets.length - 1]!.handlers['connect']!();

    for (const socket of sockets) {
      expect(socket.emit).not.toHaveBeenCalled();
    }
  });

  it('gives the canned reply when the lazy reconnect cannot connect, and sends nothing later', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());
    manager.disconnect();
    jest.useFakeTimers();
    const onFallbackReply = jest.fn();
    manager.sendMessage('billing question', undefined, onFallbackReply);
    await flush();

    sockets[1]!.handlers['connect_error']!(new Error('transport error'));
    jest.advanceTimersByTime(1000);

    expect(onFallbackReply).toHaveBeenCalledTimes(1);
    expect(onFallbackReply.mock.calls[0][0].sender).toBe('bot');
    sockets[1]!.handlers['connect']!();
    expect(sockets[1]!.emit).not.toHaveBeenCalled();
  });

  it('while socket.io is still retrying, later messages get the canned reply as before', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());
    manager.disconnect();
    jest.useFakeTimers();
    manager.sendMessage('first');
    await flush();
    sockets[1]!.handlers['connect_error']!(new Error('transport error'));

    const onFallbackReply = jest.fn();
    manager.sendMessage('second', undefined, onFallbackReply);
    jest.advanceTimersByTime(1000);

    expect(onFallbackReply).toHaveBeenCalledTimes(1);
    expect(mockIo).toHaveBeenCalledTimes(2);
  });

  it('retries on the next message when the server refused the reconnect', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());
    manager.disconnect();
    manager.sendMessage('first');
    await flush();
    sockets[1]!.active = false;
    sockets[1]!.handlers['connect_error']!(new Error('RATE_LIMIT_EXCEEDED'));
    await flush();
    expect(mockIo).toHaveBeenCalledTimes(2);

    manager.sendMessage('second');
    await flush();

    expect(mockIo).toHaveBeenCalledTimes(3);
  });

  it('gives the canned reply when io() itself throws during a lazy reconnect, and can retry', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());
    manager.disconnect();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockIo.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    jest.useFakeTimers();
    const onFallbackReply = jest.fn();

    manager.sendMessage('first', undefined, onFallbackReply);
    await flush();
    jest.advanceTimersByTime(1000);
    expect(onFallbackReply).toHaveBeenCalledTimes(1);

    manager.sendMessage('second');
    await flush();
    expect(sockets).toHaveLength(2);
  });

  it('a server disconnect releases the socket without reconnecting by itself', async () => {
    const manager = await load();
    const spies = callbacks();
    await manager.initSocket(spies);
    sockets[0]!.handlers['connect']!();
    const handlers = { ...sockets[0]!.handlers };
    jest.useFakeTimers();

    handlers['chat_error']!({ code: 'UNAUTHORIZED', message: 'expired' });
    handlers['disconnect']!('io server disconnect');
    jest.advanceTimersByTime(60 * 60 * 1000);
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockIo).toHaveBeenCalledTimes(1);
    expect(spies.onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'UNAUTHORIZED' })
    );
    expect(spies.onConnectionChange).toHaveBeenLastCalledWith(false);
    expect(manager.getStatus()).toEqual({
      initialized: false,
      connected: false,
      authenticated: false,
    });

    manager.sendMessage('hello again');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(openTransport(1)).toEqual([{ token: 'token-2' }]);
  });

  it('chat_error UNAUTHORIZED alone opens and closes nothing', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());

    sockets[0]!.handlers['chat_error']!({ code: 'UNAUTHORIZED', message: '' });
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sockets[0]!.disconnect).not.toHaveBeenCalled();
  });

  it('leaves a dropped transport to socket.io and keeps the canned reply', async () => {
    const manager = await load();
    await manager.initSocket(callbacks());
    sockets[0]!.handlers['connect']!();
    sockets[0]!.handlers['disconnect']!('transport close');
    jest.useFakeTimers();
    const onFallbackReply = jest.fn();

    manager.sendMessage('billing', undefined, onFallbackReply);
    jest.advanceTimersByTime(1000);

    expect(sockets[0]!.disconnect).not.toHaveBeenCalled();
    expect(manager.getStatus().initialized).toBe(true);
    expect(onFallbackReply).toHaveBeenCalledTimes(1);
    expect(mockIo).toHaveBeenCalledTimes(1);
  });

  it('stays in the offline canned-reply mode after disconnect() when no chat URL is set', async () => {
    process.env['NEXT_PUBLIC_SOCKET_CHAT_URL'] = '';
    const manager = await load();
    await manager.initSocket(callbacks());
    manager.disconnect();
    jest.useFakeTimers();
    const onFallbackReply = jest.fn();

    manager.sendMessage('billing', undefined, onFallbackReply);
    jest.advanceTimersByTime(1000);

    expect(onFallbackReply).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockIo).not.toHaveBeenCalled();
  });

  describe('transport reconnect', () => {
    /** Connects, completes the first handshake, then loses the transport. */
    async function connectAndDrop(spies = callbacks()) {
      const manager = await load();
      await manager.initSocket(spies);
      const first = openTransport();
      sockets[0]!.handlers['connect']!();
      sockets[0]!.handlers['disconnect']!('transport close');
      return { manager, spies, first };
    }

    const heldFetch = () => {
      let answer!: (value: unknown) => void;
      fetchMock.mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve))
      );
      return (value: unknown) => answer(value);
    };

    it('sends the already fetched token on the first handshake, without a second fetch', async () => {
      const manager = await load();
      await manager.initSocket(callbacks());

      const sent = openTransport();
      await flush();

      expect(sent).toEqual([{ token: 'token-1' }]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('sends a newly fetched token on every reconnect', async () => {
      const { manager, first } = await connectAndDrop();

      const second = openTransport();
      await flush();
      sockets[0]!.handlers['disconnect']!('ping timeout');
      const third = openTransport();
      await flush();

      expect(first).toEqual([{ token: 'token-1' }]);
      expect(second).toEqual([{ token: 'token-2' }]);
      expect(third).toEqual([{ token: 'token-3' }]);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(mockIo).toHaveBeenCalledTimes(1);
      expect(manager.getStatus().authenticated).toBe(true);
    });

    it('closes the socket instead of continuing as a guest when the session has ended', async () => {
      tokens = ['token-1', null, 'token-3'];
      const { manager, spies } = await connectAndDrop();

      const sent = openTransport();
      await flush();

      expect(sent).toEqual([]);
      expect(sockets[0]!.disconnect).toHaveBeenCalledTimes(1);
      expect(spies.onConnectionChange).toHaveBeenLastCalledWith(false);
      expect(spies.onTyping).toHaveBeenLastCalledWith(false);
      expect(manager.getStatus()).toEqual({
        initialized: false,
        connected: false,
        authenticated: false,
      });
    });

    it('a guest socket reconnects as a guest', async () => {
      tokens = [null, null];
      const { manager } = await connectAndDrop();

      const sent = openTransport();
      await flush();

      expect(sent).toEqual([{ token: null }]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(sockets[0]!.disconnect).not.toHaveBeenCalled();
      expect(manager.getStatus().authenticated).toBe(false);
    });

    it('reports an authenticated socket once a guest has signed in by the reconnect', async () => {
      tokens = [null, 'token-2'];
      const { manager } = await connectAndDrop();

      const sent = openTransport();
      await flush();

      expect(sent).toEqual([{ token: 'token-2' }]);
      expect(manager.getStatus().authenticated).toBe(true);
    });

    const unanswered: Array<[string, () => Promise<unknown>]> = [
      ['the fetch fails', () => Promise.reject(new Error('offline'))],
      [
        'the route answers 500',
        async () => ({ ok: false, status: 500, json: async () => ({}) }),
      ],
    ];

    it.each(unanswered)(
      'an authenticated socket is neither replayed nor downgraded when %s',
      async (_case, answer) => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { manager } = await connectAndDrop();
        fetchMock.mockImplementationOnce(answer);

        const sent = openTransport();
        await flush();

        expect(sent).toEqual([]);
        expect(sockets[0]!.disconnect).toHaveBeenCalledTimes(1);
        expect(manager.getStatus().initialized).toBe(false);

        // the next message asks again and is delivered under the account
        const message = manager.sendMessage('still me');
        await flush();
        expect(openTransport(1)).toEqual([{ token: 'token-2' }]);
        sockets[1]!.handlers['connect']!();
        expect(sockets[1]!.emit).toHaveBeenCalledWith(
          'client_message',
          expect.objectContaining({ id: message.id })
        );
      }
    );

    it.each(unanswered)(
      'a guest socket reconnects as a guest when %s',
      async (_case, answer) => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        tokens = [null];
        await connectAndDrop();
        fetchMock.mockImplementationOnce(answer);

        const sent = openTransport();
        await flush();

        expect(sent).toEqual([{ token: null }]);
        expect(sockets[0]!.disconnect).not.toHaveBeenCalled();
      }
    );

    it('answers a waiting message offline when the refresh cannot be asked', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const manager = await load();
      await manager.initSocket(callbacks());
      manager.disconnect();
      jest.useFakeTimers();
      const onFallbackReply = jest.fn();
      manager.sendMessage('billing', undefined, onFallbackReply);
      await flush();
      openTransport(1);
      // lost before the server acknowledged the handshake
      sockets[1]!.handlers['disconnect']!('transport close');
      fetchMock.mockImplementationOnce(() =>
        Promise.reject(new Error('offline'))
      );

      openTransport(1);
      await flush();
      jest.advanceTimersByTime(1000);

      expect(onFallbackReply).toHaveBeenCalledTimes(1);
    });

    it('sends nothing when disconnect() lands while the refresh is on its way', async () => {
      const { manager } = await connectAndDrop();
      const answer = heldFetch();

      const sent = openTransport();
      manager.disconnect();
      answer(tokenResponse('stale-token'));
      await flush();

      expect(sent).toEqual([]);
      expect(mockIo).toHaveBeenCalledTimes(1);
      expect(manager.getStatus()).toEqual({
        initialized: false,
        connected: false,
        authenticated: false,
      });
    });

    it('a late "no session" answer for a closed socket leaves the newer one alone', async () => {
      const { manager } = await connectAndDrop();
      const answer = heldFetch();
      openTransport();
      manager.disconnect();
      await manager.initSocket();

      answer(tokenResponse(null));
      await flush();

      expect(sockets[1]!.disconnect).not.toHaveBeenCalled();
      expect(manager.getStatus()).toEqual({
        initialized: true,
        connected: false,
        authenticated: true,
      });
    });

    it('sends nothing for a transport that was lost while its refresh was on its way', async () => {
      await connectAndDrop();
      const answerLost = heldFetch();
      const lost = openTransport();
      sockets[0]!.handlers['disconnect']!('transport close');

      // answered while socket.io is still opening the next transport
      answerLost(tokenResponse('token-for-lost-transport'));
      await flush();
      const next = openTransport();
      await flush();

      expect(lost).toEqual([]);
      expect(next).toEqual([{ token: 'token-2' }]);
    });

    it('sends one handshake when an older refresh settles after a newer one', async () => {
      await connectAndDrop();
      const answerOlder = heldFetch();
      const older = openTransport();
      const newer = openTransport();
      await flush();

      answerOlder(tokenResponse('older-token'));
      await flush();

      expect(older).toEqual([]);
      expect(newer).toEqual([{ token: 'token-2' }]);
    });
  });
});
