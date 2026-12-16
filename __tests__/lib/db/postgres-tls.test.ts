/**
 * @jest-environment node
 *
 * WS-19 (CODE-07): the TLS options of the Postgres pool. Without
 * POSTGRES_CA_CERT the server is not verified, as before; with it the pool pins
 * those certificates and refuses any configuration that would drop the pin.
 *
 * The certificates are public roots that ship with Node: these tests only parse
 * them. The handshakes are in pool-tls.test.ts.
 */
import fs from 'fs';
import path from 'path';
import { rootCertificates } from 'tls';
import { inspect } from 'util';

type Module = typeof import('@/lib/db/postgres-tls');

const ROOT_ONE = rootCertificates[0]!;
const ROOT_TWO = rootCertificates[1]!;

const URL_WITH_SECRETS =
  'postgresql://leak_user:leak_password@leak-host:6543/leak_db';

const env = (bundle?: string): NodeJS.ProcessEnv =>
  (bundle === undefined
    ? {}
    : { POSTGRES_CA_CERT: bundle }) as NodeJS.ProcessEnv;

/** A fresh module, so the once-per-process warning starts over. */
async function load(): Promise<Module> {
  jest.resetModules();
  return import('@/lib/db/postgres-tls');
}

function caught(work: () => unknown): Error {
  try {
    work();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a throw, got a value');
}

/** What a log of this error could ever show: message, stack, cause, fields. */
const everything = (error: Error): string =>
  `${error.message}\n${inspect(error, { depth: 5, showHidden: true })}`;

let warn: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  warn.mockRestore();
});

describe('POSTGRES_CA_CERT unset', () => {
  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['whitespace only', '  \n\t '],
    ['escaped newlines only', '\\n\\r\\n'],
  ])('keeps the unverified TLS of before (%s)', async (_name, value) => {
    const { buildPostgresSslOptions } = await load();

    expect(buildPostgresSslOptions(URL_WITH_SECRETS, env(value))).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('warns once per process, naming the variable and nothing of the URL', async () => {
    const { buildPostgresSslOptions } = await load();

    buildPostgresSslOptions(URL_WITH_SECRETS, env());
    buildPostgresSslOptions(URL_WITH_SECRETS, env());

    expect(warn).toHaveBeenCalledTimes(1);
    const text = warn.mock.calls[0].join(' ');
    expect(text).toContain('POSTGRES_CA_CERT');
    expect(text).toContain('not verified');
    expect(text).not.toContain('leak');
  });

  it('changes nothing for a URL that pinned mode would refuse', async () => {
    const { buildPostgresSslOptions } = await load();

    expect(
      buildPostgresSslOptions(`${URL_WITH_SECRETS}?sslmode=require`, env())
    ).toEqual({ rejectUnauthorized: false });
    expect(buildPostgresSslOptions('http://[', env())).toEqual({
      rejectUnauthorized: false,
    });
  });
});

describe('POSTGRES_CA_CERT set', () => {
  it('pins one certificate, verifies it, and skips only the name check', async () => {
    const { buildPostgresSslOptions } = await load();

    const options = buildPostgresSslOptions(URL_WITH_SECRETS, env(ROOT_ONE));

    expect(options).toEqual({
      ca: [ROOT_ONE],
      rejectUnauthorized: true,
      checkServerIdentity: expect.any(Function),
    });
    expect(
      (options as { checkServerIdentity: () => unknown }).checkServerIdentity()
    ).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('reads process.env when no env is handed in', async () => {
    const original = process.env['POSTGRES_CA_CERT'];
    process.env['POSTGRES_CA_CERT'] = ROOT_TWO;
    try {
      const { buildPostgresSslOptions } = await load();

      expect(buildPostgresSslOptions(URL_WITH_SECRETS)).toMatchObject({
        ca: [ROOT_TWO],
        rejectUnauthorized: true,
      });
    } finally {
      if (original === undefined) delete process.env['POSTGRES_CA_CERT'];
      else process.env['POSTGRES_CA_CERT'] = original;
    }
  });

  it.each([
    ['newlines', `${ROOT_ONE}\n${ROOT_TWO}`],
    ['CRLF', `${ROOT_ONE}\n${ROOT_TWO}\n`.replace(/\n/g, '\r\n')],
    [
      'comment lines and blank lines',
      `# current root\n${ROOT_ONE}\n\n  # next root\n${ROOT_TWO}\n`,
    ],
    [
      'one line with literal \\n',
      `${ROOT_ONE}\n${ROOT_TWO}\n`.replace(/\n/g, '\\n'),
    ],
    [
      'one line with literal \\r\\n',
      `${ROOT_ONE}\n${ROOT_TWO}\n`.replace(/\n/g, '\\r\\n'),
    ],
  ])('splits a bundle into its certificates (%s)', async (_name, bundle) => {
    const { buildPostgresSslOptions } = await load();

    expect(
      buildPostgresSslOptions(URL_WITH_SECRETS, env(bundle))
    ).toMatchObject({ ca: [ROOT_ONE, ROOT_TWO], rejectUnauthorized: true });
  });

  const BROKEN =
    '-----BEGIN CERTIFICATE-----\nbm90IGEgY2VydGlmaWNhdGU=\n-----END CERTIFICATE-----';

  it.each([
    ['not PEM', 'leak_value'],
    ['only a comment', '# leak_value'],
    ['BEGIN without END', ROOT_ONE.replace('-----END CERTIFICATE-----', '')],
    ['END without BEGIN', ROOT_ONE.replace('-----BEGIN CERTIFICATE-----', '')],
    ['a block that is not a certificate', BROKEN],
    ['a good block and a broken one', `${ROOT_ONE}\n${BROKEN}`],
    [
      'a good block and a truncated one',
      `${ROOT_ONE}\n-----BEGIN CERTIFICATE-----\nMIIB`,
    ],
    [
      'a truncated block and a good one',
      `-----BEGIN CERTIFICATE-----\nMIIB\n${ROOT_ONE}`,
    ],
    ['trailing text', `${ROOT_ONE}\nleak_value`],
    ['surrounding quotes', `"${ROOT_ONE}"`],
    [
      'a block that holds a key',
      `${ROOT_ONE}\n-----BEGIN PUBLIC KEY-----\nleak_value\n-----END PUBLIC KEY-----`,
    ],
  ])('fails closed on %s', async (_name, bundle) => {
    const { buildPostgresSslOptions } = await load();

    const error = caught(() =>
      buildPostgresSslOptions(URL_WITH_SECRETS, env(bundle))
    );

    expect(error.message).toContain('POSTGRES_CA_CERT');
    expect(everything(error)).not.toContain('leak');
  });

  // pg lets these replace the `ssl` object that was built in code.
  it.each([
    ['sslmode', 'sslmode=require'],
    ['sslmode', 'sslmode=disable'],
    ['sslmode', 'sslmode=no-verify'],
    ['sslmode', 'sslmode=verify-full'],
    ['sslmode', 'SSLMODE=require'],
    ['sslmode', 'SslMode=require'],
    ['sslmode', 'sslmode'],
    ['sslmode', 'ssl%6Dode=disable'],
    ['sslrootcert', 'sslrootcert=/leak/path.pem'],
    ['sslrootcert', 'SSLROOTCERT=/leak/path.pem'],
    ['sslrootcert', 'sslRootCert=/leak/path.pem'],
    ['ssl', 'ssl=0'],
    ['ssl', 'ssl='],
    ['ssl', 'SSL=true'],
    ['ssl', 'Ssl=false'],
  ])('refuses "%s" in the URL (?%s)', async (key, query) => {
    const { buildPostgresSslOptions } = await load();

    for (const url of [
      `${URL_WITH_SECRETS}?${query}`,
      `${URL_WITH_SECRETS}?application_name=leak_app&${query}`,
    ]) {
      const error = caught(() => buildPostgresSslOptions(url, env(ROOT_ONE)));

      expect(error.message).toContain(`"${key}"`);
      expect(everything(error)).not.toContain('leak');
      expect(everything(error)).not.toContain('6543');
      expect(everything(error)).not.toContain('://');
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses the parameter in a URL with no host, which pg also accepts', async () => {
    const { buildPostgresSslOptions } = await load();

    expect(() =>
      buildPostgresSslOptions(
        'postgresql://u:p@/db?sslmode=disable',
        env(ROOT_ONE)
      )
    ).toThrow('"sslmode"');
  });

  it.each([
    ['an unclosed IPv6 host', 'postgresql://leak_user:leak_password@[leak/db'],
    [
      'a port that is not a number',
      'postgresql://leak_user:leak_password@leak-host:port/db',
    ],
  ])('refuses %s without echoing it', async (_name, url) => {
    const { buildPostgresSslOptions } = await load();

    const error = caught(() => buildPostgresSslOptions(url, env(ROOT_ONE)));

    expect(error.message).toContain('DATABASE_URL');
    expect(everything(error)).not.toContain('leak');
    expect(everything(error)).not.toContain('://');
  });

  it.each([
    ['undefined', undefined],
    ['empty', ''],
    ['no query', URL_WITH_SECRETS],
    [
      'ordinary parameters',
      `${URL_WITH_SECRETS}?pgbouncer=true&connection_limit=1&schema=public&application_name=sslmode`,
    ],
    ['no host', 'postgresql://u:p@/db'],
    ['a Unix socket path', '/var/run/postgresql db'],
  ])('accepts a connection string: %s', async (_name, url) => {
    const { buildPostgresSslOptions } = await load();

    expect(buildPostgresSslOptions(url, env(ROOT_ONE))).toMatchObject({
      ca: [ROOT_ONE],
      rejectUnauthorized: true,
    });
  });
});

describe('the copy in operation-service', () => {
  /** The checkout is CRLF on Windows and LF in CI: compare the text. */
  const text = (relative: string): string =>
    fs
      .readFileSync(path.join(process.cwd(), relative), 'utf8')
      .replace(/\r\n/g, '\n');

  const SOURCE = 'lib/db/postgres-tls.ts';
  const MIRROR = 'operation-service/src/prisma/postgres-tls.ts';

  it('is the same text (edit lib/db, then copy the file over)', () => {
    expect(text(MIRROR)).toBe(text(SOURCE));
  });

  it('imports only Node built-ins, so it can be copied', () => {
    const imports = [...text(SOURCE).matchAll(/from '([^']+)'/g)].map(
      (match) => match[1]
    );

    expect(imports).toEqual(['crypto']);
  });
});

describe('no other runtime code turns certificate verification off', () => {
  const ROOTS = ['app', 'lib', 'operation-service/src'];
  const SKIPPED = /(^|\/)(node_modules|__tests__|scripts)(\/|$)/;

  function sources(dir: string): string[] {
    return fs
      .readdirSync(path.join(process.cwd(), dir), { withFileTypes: true })
      .flatMap((entry) => {
        const relative = `${dir}/${entry.name}`;
        if (SKIPPED.test(relative)) return [];
        if (entry.isDirectory()) return sources(relative);
        return /\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) &&
          !/\.(spec|test)\./.test(entry.name)
          ? [relative]
          : [];
      });
  }

  const read = (relative: string): string =>
    fs.readFileSync(path.join(process.cwd(), relative), 'utf8');

  const OFF =
    /rejectUnauthorized\s*['"]?\s*[:=]\s*false|NODE_TLS_REJECT_UNAUTHORIZED/;

  it('finds the files it is meant to scan', () => {
    const files = ROOTS.flatMap(sources);

    expect(files).toEqual(
      expect.arrayContaining([
        'lib/db/pool.ts',
        'lib/db/postgres-tls.ts',
        'operation-service/src/prisma/prisma.service.ts',
        'operation-service/src/prisma/postgres-tls.ts',
      ])
    );
  });

  it('only the unset-variable fallback of the two helpers does', () => {
    expect(
      ROOTS.flatMap(sources)
        .filter((file) => OFF.test(read(file)))
        .sort()
    ).toEqual([
      'lib/db/postgres-tls.ts',
      'operation-service/src/prisma/postgres-tls.ts',
    ]);
  });

  it('and each helper returns it in exactly one place', () => {
    for (const file of [
      'lib/db/postgres-tls.ts',
      'operation-service/src/prisma/postgres-tls.ts',
    ]) {
      expect(
        read(file).match(/return \{ rejectUnauthorized: false \}/g)
      ).toHaveLength(1);
    }
  });
});
