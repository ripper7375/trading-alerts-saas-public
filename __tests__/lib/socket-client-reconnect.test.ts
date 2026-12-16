/**
 * @jest-environment node
 */
/**
 * lib/socket-client.ts against a real Socket.IO server on localhost: what the
 * chat server is sent when the transport drops and socket.io reconnects. The
 * server side verifies with the chat stack's own `verifyChatToken()` and treats
 * a bad token as `apps/server/src/index.ts` does (guest + chat_error).
 */
import { randomBytes } from 'crypto';
import { createServer, type Server as HttpServer } from 'http';
import type { AddressInfo } from 'net';

import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';

const SECRET = randomBytes(32).toString('hex');
const TOKEN_TTL_SECONDS = 300;

/** A chat token with `secondsLeft` of its 300 s lifetime to go. */
function mint(secondsLeft: number): string {
  const iat = Math.floor(Date.now() / 1000) - (TOKEN_TTL_SECONDS - secondsLeft);
  return jwt.sign({ userId: 'user-1', tier: 'PRO', iat }, SECRET, {
    algorithm: 'HS256',
    issuer: 'davintrade',
    audience: 'chat-api',
    expiresIn: TOKEN_TTL_SECONDS,
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('condition never became true');
    await sleep(20);
  }
}

const originalFetch = global.fetch;
const originalEnv = process.env;

describe('chatSocketManager — real transport reconnect', () => {
  let httpServer: HttpServer;
  let io: Server;
  /** The tier the server gave each accepted handshake. */
  let tiers: string[];
  /** Open engine.io connections, newest last. */
  let transports: Array<{ close(): void }>;
  let manager: typeof import('@/lib/socket-client').chatSocketManager;
  let fetchMock: jest.Mock;
  const onError = jest.fn();

  const tokenResponse = (token: string | null) => ({
    ok: true,
    json: async () => ({ token }),
  });

  /** A transport drop: socket.io-client reconnects by itself. */
  const dropTransport = () => transports[transports.length - 1]!.close();

  beforeEach(async () => {
    jest.resetModules();
    onError.mockClear();
    tiers = [];
    transports = [];
    process.env = { ...originalEnv, CHAT_JWT_SECRET: SECRET };
    const { verifyChatToken } = await import(
      '../../infra/contabo-chat-stack/apps/server/src/auth'
    );

    httpServer = createServer();
    io = new Server(httpServer);
    io.engine.on('connection', (transport) => transports.push(transport));
    io.use((socket, next) => {
      try {
        const identity = verifyChatToken(socket.handshake.auth?.token);
        socket.data = { tier: identity?.tier ?? 'GUEST', invalid: false };
      } catch {
        socket.data = { tier: 'GUEST', invalid: true };
      }
      next();
    });
    io.on('connection', (socket) => {
      tiers.push(socket.data.tier);
      if (socket.data.invalid) {
        socket.emit('chat_error', { code: 'UNAUTHORIZED', message: '' });
      }
    });
    await new Promise<void>((resolve) =>
      httpServer.listen(0, '127.0.0.1', resolve)
    );

    const { port } = httpServer.address() as AddressInfo;
    process.env['NEXT_PUBLIC_SOCKET_CHAT_URL'] = `http://127.0.0.1:${port}`;
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    ({ chatSocketManager: manager } = await import('@/lib/socket-client'));
  });

  afterEach(async () => {
    manager.disconnect();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    global.fetch = originalFetch;
    process.env = originalEnv;
  });

  it('re-authenticates with a fresh token after the first one has expired', async () => {
    const first = mint(2);
    fetchMock
      .mockResolvedValueOnce(tokenResponse(first))
      .mockImplementation(async () => tokenResponse(mint(TOKEN_TTL_SECONDS)));
    await manager.initSocket({ onError });
    await until(() => manager.getStatus().connected);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await sleep(3000);
    expect(() => jwt.verify(first, SECRET)).toThrow('jwt expired');
    dropTransport();
    await until(() => tiers.length === 2 && manager.getStatus().connected);
    await sleep(200);

    expect(tiers).toEqual(['PRO', 'PRO']);
    expect(onError).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(manager.getStatus().authenticated).toBe(true);
  }, 20000);

  it('does not come back as a guest once the session has ended', async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse(mint(TOKEN_TTL_SECONDS)))
      .mockImplementation(async () => tokenResponse(null));
    await manager.initSocket({ onError });
    await until(() => manager.getStatus().connected);

    dropTransport();
    await until(() => !manager.getStatus().initialized);
    // past socket.io's own reconnection delay
    await sleep(2000);

    expect(tiers).toEqual(['PRO']);
    expect(transports.length).toBeLessThanOrEqual(2);
    expect(io.engine.clientsCount).toBe(0);
  }, 20000);

  it('keeps the new connection when the refresh of a lost transport answers late', async () => {
    let answerLost!: (value: unknown) => void;
    fetchMock
      .mockResolvedValueOnce(tokenResponse(mint(TOKEN_TTL_SECONDS)))
      .mockImplementationOnce(
        () => new Promise((resolve) => (answerLost = resolve))
      )
      .mockImplementation(async () => tokenResponse(mint(TOKEN_TTL_SECONDS)));
    await manager.initSocket({ onError });
    await until(() => manager.getStatus().connected);

    dropTransport();
    await until(() => fetchMock.mock.calls.length === 2);
    dropTransport(); // lost again before its handshake was sent
    await until(() => tiers.length === 2 && manager.getStatus().connected);
    answerLost(tokenResponse(mint(TOKEN_TTL_SECONDS)));
    await sleep(500);

    // a second CONNECT on one transport makes the server close it
    expect(tiers).toEqual(['PRO', 'PRO']);
    expect(manager.getStatus().connected).toBe(true);
    expect(io.engine.clientsCount).toBe(1);
  }, 20000);
});
