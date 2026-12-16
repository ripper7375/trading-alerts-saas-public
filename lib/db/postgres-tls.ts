/**
 * TLS options for a pg pool that reaches Postgres (WS-19, CODE-07).
 *
 * This file exists twice, with the same text: lib/db/postgres-tls.ts and
 * operation-service/src/prisma/postgres-tls.ts (operation-service deploys on its
 * own and cannot import lib/). __tests__/lib/db/postgres-tls.test.ts fails if
 * they differ: edit the first, then copy it over. It imports only Node
 * built-ins.
 *
 * Without POSTGRES_CA_CERT the connection is encrypted but the server is not
 * authenticated, as before. With it, the server must present a chain that ends
 * in one of those certificates (libpq's `verify-ca`). The name is not checked:
 * Railway's Postgres certificate is issued to `localhost`, whatever host was
 * dialled. So pin only a CA that signs nothing but this database.
 *
 * A configuration that cannot be pinned throws. It never becomes an unverified
 * connection, and no message carries the URL or the variable's value.
 */
import { X509Certificate } from 'crypto';

export type PostgresSslOptions =
  | {
      ca: string[];
      rejectUnauthorized: true;
      checkServerIdentity: () => undefined;
    }
  | { rejectUnauthorized: false };

/**
 * URL parameters that make pg replace the `ssl` object built here: with its own
 * settings, or, for `ssl=0`, `ssl=` and `sslmode=disable`, with no TLS at all.
 */
const OVERRIDING_PARAMETERS = ['sslmode', 'sslrootcert', 'ssl'];

const CERTIFICATE_BLOCK =
  /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

let warnedOnce = false;

/** The names in the URL's query string, read the way pg reads them. */
function parameterNames(connectionString: string): string[] {
  // A Unix socket path: pg takes no parameters from it.
  if (connectionString.startsWith('/')) return [];

  let url: URL;
  try {
    url = new URL(connectionString, 'postgres://base');
  } catch {
    try {
      // pg accepts an empty host (`user:password@/database`).
      url = new URL(
        connectionString.replace('@/', '@host/'),
        'postgres://base'
      );
    } catch {
      // Not rethrown: the URL parser's error carries its input.
      throw new Error(
        '[postgres-tls] POSTGRES_CA_CERT is set, but DATABASE_URL cannot be parsed.'
      );
    }
  }
  return Array.from(url.searchParams.keys());
}

/** Every certificate of a PEM bundle. Anything else but `#` comments throws. */
function certificatesOf(bundle: string): string[] {
  const blocks: string[] = bundle.match(CERTIFICATE_BLOCK) ?? [];
  const leftover = bundle
    .replace(CERTIFICATE_BLOCK, '')
    .replace(/^\s*#.*$/gm, '')
    .trim();

  const readable = blocks.every((block) => {
    try {
      return new X509Certificate(block) !== undefined;
    } catch {
      return false;
    }
  });

  if (blocks.length === 0 || leftover !== '' || !readable) {
    throw new Error(
      '[postgres-tls] POSTGRES_CA_CERT is not a bundle of PEM certificates.'
    );
  }
  return blocks;
}

export function buildPostgresSslOptions(
  connectionString: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): PostgresSslOptions {
  // A single-line variable stores its newlines as the two characters `\n`.
  const bundle = (env['POSTGRES_CA_CERT'] ?? '')
    .replace(/\\r\\n|\\n|\r\n/g, '\n')
    .trim();

  if (!bundle) {
    if (!warnedOnce) {
      warnedOnce = true;
      console.warn(
        '[postgres-tls] POSTGRES_CA_CERT is not set: the database connection is encrypted, but the server certificate is not verified.'
      );
    }
    return { rejectUnauthorized: false };
  }

  if (connectionString) {
    const present = parameterNames(connectionString).map((name) =>
      name.toLowerCase()
    );
    const forbidden = OVERRIDING_PARAMETERS.find((name) =>
      present.includes(name)
    );
    if (forbidden) {
      throw new Error(
        `[postgres-tls] POSTGRES_CA_CERT is set, so DATABASE_URL must not carry the "${forbidden}" parameter: pg would replace the pinned TLS options. Remove it.`
      );
    }
  }

  return {
    ca: certificatesOf(bundle),
    rejectUnauthorized: true,
    checkServerIdentity: () => undefined,
  };
}
