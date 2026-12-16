import { rootCertificates } from 'tls';
import { inspect } from 'util';

// The helper is a copy of the monolith's lib/db/postgres-tls.ts; the root suite holds the two equal
// and runs the handshakes. The certificates here are public roots that ship with Node.

type Module = typeof import('./postgres-tls');

const ROOT_ONE = rootCertificates[0];
const ROOT_TWO = rootCertificates[1];

const URL_WITH_SECRETS =
  'postgresql://leak_user:leak_password@leak-host:6543/leak_db';

const env = (bundle?: string): NodeJS.ProcessEnv =>
  (bundle === undefined
    ? {}
    : { POSTGRES_CA_CERT: bundle }) as NodeJS.ProcessEnv;

/** A fresh module, so the once-per-process warning starts over. */
function load(): Module {
  let loaded: Module | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<Module>('./postgres-tls');
  });
  return loaded as Module;
}

function caught(work: () => unknown): Error {
  try {
    work();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a throw, got a value');
}

const everything = (error: Error): string =>
  `${error.message}\n${inspect(error, { depth: 5, showHidden: true })}`;

describe('buildPostgresSslOptions', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it.each([undefined, '', '  \n '])(
    'keeps the unverified TLS of before when POSTGRES_CA_CERT is %j, warning once',
    (value) => {
      const { buildPostgresSslOptions } = load();

      expect(buildPostgresSslOptions(URL_WITH_SECRETS, env(value))).toEqual({
        rejectUnauthorized: false,
      });
      buildPostgresSslOptions(
        `${URL_WITH_SECRETS}?sslmode=require`,
        env(value)
      );

      expect(warn).toHaveBeenCalledTimes(1);
      const text = warn.mock.calls[0].join(' ');
      expect(text).toContain('POSTGRES_CA_CERT');
      expect(text).not.toContain('leak');
    }
  );

  it('pins the certificates, verifies them and skips only the name check', () => {
    const { buildPostgresSslOptions } = load();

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

  it.each([
    ['newlines', `${ROOT_ONE}\n${ROOT_TWO}`],
    ['literal \\n', `${ROOT_ONE}\n${ROOT_TWO}\n`.replace(/\n/g, '\\n')],
    ['literal \\r\\n', `${ROOT_ONE}\n${ROOT_TWO}\n`.replace(/\n/g, '\\r\\n')],
    ['comment lines', `# current root\n${ROOT_ONE}\n  # next\n${ROOT_TWO}\n`],
  ])('splits a bundle into its certificates (%s)', (_name, bundle) => {
    const { buildPostgresSslOptions } = load();

    expect(
      buildPostgresSslOptions(URL_WITH_SECRETS, env(bundle))
    ).toMatchObject({ ca: [ROOT_ONE, ROOT_TWO], rejectUnauthorized: true });
  });

  it.each([
    ['not PEM', 'leak_value'],
    ['only a comment', '# leak_value'],
    ['a truncated block', `${ROOT_ONE}\n-----BEGIN CERTIFICATE-----\nMIIB`],
    [
      'a block that is not a certificate',
      '-----BEGIN CERTIFICATE-----\nbm90IGEgY2VydA==\n-----END CERTIFICATE-----',
    ],
    ['trailing text', `${ROOT_ONE}\nleak_value`],
  ])('fails closed on %s', (_name, bundle) => {
    const { buildPostgresSslOptions } = load();

    const error = caught(() =>
      buildPostgresSslOptions(URL_WITH_SECRETS, env(bundle))
    );

    expect(error.message).toContain('POSTGRES_CA_CERT');
    expect(everything(error)).not.toContain('leak');
  });

  it.each([
    ['sslmode', 'sslmode=require'],
    ['sslmode', 'SSLMode=disable'],
    ['sslrootcert', 'SSLROOTCERT=/leak/path.pem'],
    ['ssl', 'ssl=0'],
    ['ssl', 'Ssl='],
  ])('refuses "%s" in the URL (?%s) without echoing it', (key, query) => {
    const { buildPostgresSslOptions } = load();

    const error = caught(() =>
      buildPostgresSslOptions(`${URL_WITH_SECRETS}?${query}`, env(ROOT_ONE))
    );

    expect(error.message).toContain(`"${key}"`);
    expect(everything(error)).not.toContain('leak');
    expect(everything(error)).not.toContain('://');
  });

  it('reads a URL with no host, which pg also accepts', () => {
    const { buildPostgresSslOptions } = load();

    expect(
      buildPostgresSslOptions('postgresql://u:p@/db', env(ROOT_ONE))
    ).toMatchObject({ rejectUnauthorized: true });
    expect(() =>
      buildPostgresSslOptions(
        'postgresql://u:p@/db?sslmode=disable',
        env(ROOT_ONE)
      )
    ).toThrow('"sslmode"');
  });

  it('refuses a URL it cannot parse without echoing it', () => {
    const { buildPostgresSslOptions } = load();

    const error = caught(() =>
      buildPostgresSslOptions(
        'postgresql://leak_user:leak_password@[leak/db',
        env(ROOT_ONE)
      )
    );

    expect(error.message).toContain('DATABASE_URL');
    expect(everything(error)).not.toContain('leak');
  });
});
