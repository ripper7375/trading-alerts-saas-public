/**
 * A small in-process Redis server for tests that need a REAL ioredis connection, with its real
 * connect, subscriber-mode and quit behaviour. A mocked client cannot show what a closed connection
 * does to a command sent afterwards.
 *
 * It answers only what a connection needs to open, subscribe, unsubscribe, ping and quit; any other
 * command gets `+OK`. It does not deliver published messages. Each command it receives is written to
 * `log`, in the order of arrival.
 */
import { createServer, type AddressInfo, type Socket } from 'net';

export interface RedisLogEntry {
  /** 1 for the first connection this server accepted, 2 for the second, and so on. */
  connection: number;
  /** Lower case. */
  command: string;
  args: string[];
}

export interface RedisServerFake {
  url: string;
  log: RedisLogEntry[];
  stop(): Promise<void>;
}

const bulk = (value: string): string =>
  `$${Buffer.byteLength(value)}\r\n${value}\r\n`;

/** Reads one `*<n>` array of bulk strings, or `undefined` while it is incomplete. */
function readCommand(
  data: Buffer
): { parts: string[]; rest: Buffer } | undefined {
  let at = 0;
  const readLine = (): string | undefined => {
    const end = data.indexOf('\r\n', at);
    if (end < 0) return undefined;
    const line = data.toString('utf8', at, end);
    at = end + 2;
    return line;
  };

  const header = readLine();
  if (header === undefined) return undefined;
  const parts: string[] = [];
  for (let i = 0; i < Number(header.slice(1)); i++) {
    const size = readLine();
    if (size === undefined) return undefined;
    const end = at + Number(size.slice(1));
    if (data.length < end + 2) return undefined;
    parts.push(data.toString('utf8', at, end));
    at = end + 2;
  }
  return { parts, rest: data.subarray(at) };
}

export async function startRedisServerFake({
  clientReplyDelayMs = 0,
} = {}): Promise<RedisServerFake> {
  const log: RedisLogEntry[] = [];
  const sockets = new Set<Socket>();
  let accepted = 0;

  const server = createServer((socket) => {
    const connection = ++accepted;
    const channels = new Set<string>();
    const patterns = new Set<string>();
    let pending: Buffer = Buffer.alloc(0);
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());

    // Replies leave in the order the commands arrived, as Redis sends them: a delayed one holds
    // back every reply after it.
    let sent = Promise.resolve();
    const send = (data: string): void => {
      sent = sent.then(() => void socket.write(data));
    };

    function reply(command: string, args: string[]): void {
      if (command === 'client' && clientReplyDelayMs > 0) {
        sent = sent.then(
          () =>
            new Promise((resolve) => setTimeout(resolve, clientReplyDelayMs))
        );
      }
      if (command === 'info') {
        send(bulk('loading:0\r\n'));
        return;
      }
      if (command === 'ping') {
        send('+PONG\r\n');
        return;
      }
      if (command === 'quit') {
        send('+OK\r\n');
        sent = sent.then(() => void socket.end());
        return;
      }
      if (/^p?(un)?subscribe$/.test(command)) {
        const set = command.startsWith('p') ? patterns : channels;
        for (const name of args) {
          if (command.endsWith('unsubscribe')) set.delete(name);
          else set.add(name);
          const count = channels.size + patterns.size;
          send(`*3\r\n${bulk(command)}${bulk(name)}:${count}\r\n`);
        }
        return;
      }
      send('+OK\r\n');
    }

    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      for (let next = readCommand(pending); next; next = readCommand(pending)) {
        pending = next.rest;
        const [name = '', ...args] = next.parts;
        const command = name.toLowerCase();
        log.push({ connection, command, args });
        reply(command, args);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `redis://127.0.0.1:${port}`,
    log,
    stop: () =>
      new Promise<void>((resolve) => {
        sockets.forEach((socket) => socket.destroy());
        server.close(() => resolve());
      }),
  };
}
