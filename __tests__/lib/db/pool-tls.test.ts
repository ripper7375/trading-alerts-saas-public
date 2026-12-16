/**
 * @jest-environment node
 *
 * WS-19 (CODE-07): the pool of createDatabasePool(), with the real `pg`, over
 * real TLS to a stand-in Postgres on 127.0.0.1. The stand-in answers the
 * SSLRequest, does the handshake, and accepts the startup message; that is all a
 * connect needs. Certificates are made for each run (helpers/ephemeral-certs).
 *
 * The chain copies what Railway presents: a `CN=localhost` leaf under a
 * self-signed `CN=root-ca`.
 */
import net from 'net';
import tls from 'tls';

import { Client } from 'pg';

import { createDatabasePool } from '@/lib/db/pool';

import { createAuthority, type Identity } from '../../helpers/ephemeral-certs';

jest.mock('@vercel/functions', () => ({
  __esModule: true,
  attachDatabasePool: jest.fn(),
}));

jest.setTimeout(30_000);

const root = createAuthority('root-ca');
const impostorRoot = createAuthority('root-ca');
const nextRoot = createAuthority('root-ca');

const genuine = withChain(root.issue('localhost', ['localhost']), root.cert);
const impostor = withChain(
  impostorRoot.issue('localhost', ['localhost']),
  impostorRoot.cert
);
/** Signed by the pinned root, but for a name the client does not check for. */
const otherName = withChain(
  root.issue('db.invalid', ['db.invalid']),
  root.cert
);

/** The server sends the leaf and the root, as the real one does. */
function withChain(leaf: Identity, rootCert: string): Identity {
  return { cert: `${leaf.cert}${rootCert}`, key: leaf.key };
}

const servers: Array<() => Promise<void>> = [];

/** `identity: null` is a server that refuses TLS. */
async function standIn(identity: Identity | null): Promise<number> {
  const sockets = new Set<net.Socket>();
  // AuthenticationOk, then ReadyForQuery (idle).
  const welcome = Buffer.from([
    0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49,
  ]);
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
    socket.once('data', (first) => {
      const isSslRequest =
        first.length === 8 && first.readUInt32BE(4) === 80877103;
      if (!isSslRequest) {
        socket.write(welcome); // a plaintext startup message
        return;
      }
      if (!identity) {
        socket.write('N');
        return;
      }
      socket.write('S');
      const secured = new tls.TLSSocket(socket, {
        isServer: true,
        cert: identity.cert,
        key: identity.key,
      });
      secured.on('error', () => undefined);
      secured.once('data', () => secured.write(welcome));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return (server.address() as net.AddressInfo).port;
}

const urlFor = (port: number): string =>
  `postgresql://fixture@127.0.0.1:${port}/fixture`;

interface Connected {
  encrypted: boolean;
  authorized: boolean;
}

/** One checkout from the application's own pool. */
async function connect(
  port: number,
  { bundle, query = '' }: { bundle?: string; query?: string } = {}
): Promise<Connected> {
  process.env['DATABASE_URL'] = `${urlFor(port)}${query}`;
  if (bundle === undefined) delete process.env['POSTGRES_CA_CERT'];
  else process.env['POSTGRES_CA_CERT'] = bundle;

  const pool = createDatabasePool();
  try {
    const client = await pool.connect();
    const { stream } = (
      client as unknown as { connection: { stream: Partial<tls.TLSSocket> } }
    ).connection;
    client.release();
    return {
      encrypted: stream.encrypted === true,
      authorized: stream.authorized === true,
    };
  } finally {
    await pool.end();
  }
}

const ORIGINAL_ENV = { ...process.env };
let warn: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  warn.mockRestore();
  process.env = { ...ORIGINAL_ENV };
  await Promise.all(servers.splice(0).map((close) => close()));
});

const UNTRUSTED =
  /SELF_SIGNED_CERT_IN_CHAIN|CERT_SIGNATURE_FAILURE|UNABLE_TO_VERIFY/;

describe('without POSTGRES_CA_CERT', () => {
  it('accepts an impostor: encrypted, server not verified (the finding)', async () => {
    await expect(connect(await standIn(impostor))).resolves.toEqual({
      encrypted: true,
      authorized: false,
    });
  });
});

describe('with POSTGRES_CA_CERT', () => {
  it('refuses the impostor', async () => {
    await expect(
      connect(await standIn(impostor), { bundle: root.cert })
    ).rejects.toMatchObject({ code: expect.stringMatching(UNTRUSTED) });
  });

  it('accepts the pinned root over 127.0.0.1, verified', async () => {
    await expect(
      connect(await standIn(genuine), { bundle: root.cert })
    ).resolves.toEqual({ encrypted: true, authorized: true });
  });

  it('accepts it when the variable is one line with literal \\n', async () => {
    await expect(
      connect(await standIn(genuine), {
        bundle: root.cert.replace(/\n/g, '\\n'),
      })
    ).resolves.toEqual({ encrypted: true, authorized: true });
  });

  it('accepts a leaf whose name is not the dialled one (verify-ca)', async () => {
    await expect(
      connect(await standIn(otherName), { bundle: root.cert })
    ).resolves.toEqual({ encrypted: true, authorized: true });
  });

  it('control: with the default name check that same leaf is refused', async () => {
    const client = new Client({
      connectionString: urlFor(await standIn(otherName)),
      ssl: { ca: [root.cert], rejectUnauthorized: true },
    });

    await expect(client.connect()).rejects.toMatchObject({
      code: 'ERR_TLS_CERT_ALTNAME_INVALID',
    });
  });

  it('accepts either root of a two-certificate bundle (rotation)', async () => {
    const bundle = `${nextRoot.cert}${root.cert}`;
    const next = withChain(
      nextRoot.issue('localhost', ['localhost']),
      nextRoot.cert
    );

    for (const identity of [genuine, next]) {
      await expect(
        connect(await standIn(identity), { bundle })
      ).resolves.toEqual({ encrypted: true, authorized: true });
    }
  });

  it('does not fall back to plaintext when the server refuses TLS', async () => {
    await expect(
      connect(await standIn(null), { bundle: root.cert })
    ).rejects.toThrow('does not support SSL');
  });

  it('refuses a URL that would switch TLS off, before connecting', async () => {
    const port = await standIn(genuine);

    await expect(
      connect(port, { bundle: root.cert, query: '?ssl=0' })
    ).rejects.toThrow('"ssl"');
  });
});

describe('why the guard exists: pg lets the URL replace the `ssl` object', () => {
  const pinned = { ca: [root.cert], rejectUnauthorized: true };

  it.each(['?ssl=0', '?ssl=', '?sslmode=disable'])(
    '%s drops the pin and talks plaintext',
    async (query) => {
      const client = new Client({
        connectionString: `${urlFor(await standIn(null))}${query}`,
        ssl: pinned,
      });

      await client.connect();
      expect(
        (client as unknown as { connection: { stream: object } }).connection
          .stream
      ).not.toBeInstanceOf(tls.TLSSocket);
      await client.end();
    }
  );
});
