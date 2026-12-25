/**
 * A small in-process Redis server that DELIVERS published messages, for tests with more than one
 * connection to "one Redis": real ioredis, the real socket.io Redis adapter, real subscriber mode.
 *
 * It knows SUBSCRIBE, PSUBSCRIBE (trailing `*` only), their UN- forms, PUBLISH, INFO, PING and QUIT;
 * any other command gets `+OK`. Payloads are passed on byte for byte (the adapter's are binary).
 */
import { createServer, type AddressInfo, type Socket } from 'net';

export interface RedisPubSubFake {
  url: string;
  /** How many connections are subscribed to this channel by name. */
  subscriberCount(channel: string): number;
  stop(): Promise<void>;
}

interface Connection {
  socket: Socket;
  channels: Set<string>;
  patterns: Set<string>;
}

const CRLF = Buffer.from('\r\n');

const bulk = (value: Buffer | string): Buffer => {
  const bytes = Buffer.from(value);
  return Buffer.concat([Buffer.from(`$${bytes.length}\r\n`), bytes, CRLF]);
};

const array = (...items: Buffer[]): Buffer =>
  Buffer.concat([Buffer.from(`*${items.length}\r\n`), ...items]);

const integer = (value: number): Buffer => Buffer.from(`:${value}\r\n`);

const matches = (pattern: string, channel: string): boolean =>
  pattern.endsWith('*')
    ? channel.startsWith(pattern.slice(0, -1))
    : channel === pattern;

/** Reads one `*<n>` array of bulk strings, or `undefined` while it is incomplete. */
function readCommand(
  data: Buffer
): { parts: Buffer[]; rest: Buffer } | undefined {
  let at = 0;
  const readLine = (): string | undefined => {
    const end = data.indexOf(CRLF, at);
    if (end < 0) return undefined;
    const line = data.toString('utf8', at, end);
    at = end + 2;
    return line;
  };

  const header = readLine();
  if (header === undefined) return undefined;
  const parts: Buffer[] = [];
  for (let i = 0; i < Number(header.slice(1)); i++) {
    const size = readLine();
    if (size === undefined) return undefined;
    const end = at + Number(size.slice(1));
    if (data.length < end + 2) return undefined;
    parts.push(data.subarray(at, end));
    at = end + 2;
  }
  return { parts, rest: data.subarray(at) };
}

export async function startRedisPubSubFake(): Promise<RedisPubSubFake> {
  const connections = new Set<Connection>();

  function publish(channel: string, payload: Buffer): number {
    let receivers = 0;
    for (const { socket, channels, patterns } of connections) {
      if (channels.has(channel)) {
        socket.write(array(bulk('message'), bulk(channel), bulk(payload)));
        receivers++;
      }
      for (const pattern of patterns) {
        if (!matches(pattern, channel)) continue;
        socket.write(
          array(bulk('pmessage'), bulk(pattern), bulk(channel), bulk(payload))
        );
        receivers++;
      }
    }
    return receivers;
  }

  function reply(
    connection: Connection,
    command: string,
    args: Buffer[]
  ): void {
    const { socket, channels, patterns } = connection;
    if (command === 'info') {
      socket.write(bulk('loading:0\r\n'));
    } else if (command === 'ping') {
      socket.write('+PONG\r\n');
    } else if (command === 'quit') {
      socket.end('+OK\r\n');
    } else if (command === 'publish') {
      const [channel = Buffer.alloc(0), payload = Buffer.alloc(0)] = args;
      socket.write(integer(publish(channel.toString(), payload)));
    } else if (/^p?(un)?subscribe$/.test(command)) {
      const set = command.startsWith('p') ? patterns : channels;
      for (const name of args.map(String)) {
        if (command.endsWith('unsubscribe')) set.delete(name);
        else set.add(name);
        const count = integer(channels.size + patterns.size);
        socket.write(array(bulk(command), bulk(name), count));
      }
    } else {
      socket.write('+OK\r\n');
    }
  }

  const server = createServer((socket) => {
    const connection: Connection = {
      socket,
      channels: new Set(),
      patterns: new Set(),
    };
    let pending: Buffer = Buffer.alloc(0);
    connections.add(connection);
    socket.on('close', () => connections.delete(connection));
    socket.on('error', () => socket.destroy());

    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      for (let next = readCommand(pending); next; next = readCommand(pending)) {
        pending = next.rest;
        const [name = Buffer.alloc(0), ...args] = next.parts;
        reply(connection, name.toString().toLowerCase(), args);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `redis://127.0.0.1:${port}`,
    subscriberCount: (channel) =>
      [...connections].filter(({ channels }) => channels.has(channel)).length,
    stop: () =>
      new Promise<void>((resolve) => {
        connections.forEach(({ socket }) => socket.destroy());
        server.close(() => resolve());
      }),
  };
}
