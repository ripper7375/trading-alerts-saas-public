/**
 * Throwaway X.509 certificates for TLS tests, made in memory with Node's own
 * crypto: no certificate or key is committed, and no `openssl` binary is needed.
 * P-256, ecdsa-with-SHA256, valid from yesterday to tomorrow.
 *
 * Like the real chain, a CA carries a subject key identifier and its leaves
 * carry the matching authority key identifier. OpenSSL needs them to tell two
 * CAs of the same name apart in one bundle.
 */
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  X509Certificate,
  type KeyObject,
} from 'crypto';

export interface Identity {
  /** The certificate, PEM. */
  cert: string;
  /** Its private key, PEM. */
  key: string;
}

export interface Authority {
  /** The self-signed CA certificate, PEM. */
  cert: string;
  /** A server certificate signed by this CA, valid for exactly these names. */
  issue: (commonName: string, dnsNames: string[]) => Identity;
}

/** One DER element: tag, length, content. */
function der(tag: number, ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content);
  const length: number[] = [];
  if (body.length < 0x80) {
    length.push(body.length);
  } else {
    for (let rest = body.length; rest > 0; rest >>= 8) {
      length.unshift(rest & 0xff);
    }
    length.unshift(0x80 | length.length);
  }
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
}

const sequence = (...content: Buffer[]): Buffer => der(0x30, ...content);
const oid = (...bytes: number[]): Buffer => der(0x06, Buffer.from(bytes));

const ECDSA_SHA256 = sequence(
  oid(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02)
);
const COMMON_NAME = oid(0x55, 0x04, 0x03);
const BASIC_CONSTRAINTS = oid(0x55, 0x1d, 0x13);
const SUBJECT_ALT_NAME = oid(0x55, 0x1d, 0x11);
const SUBJECT_KEY_ID = oid(0x55, 0x1d, 0x0e);
const AUTHORITY_KEY_ID = oid(0x55, 0x1d, 0x23);
const TRUE = der(0x01, Buffer.from([0xff]));

const distinguishedName = (commonName: string): Buffer =>
  sequence(
    der(0x31, sequence(COMMON_NAME, der(0x0c, Buffer.from(commonName))))
  );

/** UTCTime, `YYMMDDHHMMSSZ`. */
const utcTime = (date: Date): Buffer =>
  der(
    0x17,
    Buffer.from(
      `${date.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`,
      'ascii'
    )
  );

const extension = (id: Buffer, critical: boolean, value: Buffer): Buffer =>
  sequence(id, ...(critical ? [TRUE] : []), der(0x04, value));

const keyId = (publicKey: KeyObject): Buffer =>
  createHash('sha1')
    .update(publicKey.export({ type: 'spki', format: 'der' }))
    .digest();

function certificate(options: {
  subject: string;
  issuer: string;
  publicKey: KeyObject;
  signingKey: KeyObject;
  issuerKey: KeyObject;
  isAuthority: boolean;
  dnsNames: string[];
}): string {
  const day = 24 * 60 * 60 * 1000;
  const serial = randomBytes(8);
  serial[0] = (serial[0]! & 0x3f) | 0x40; // positive, no leading zero byte

  const extensions = [
    extension(
      BASIC_CONSTRAINTS,
      true,
      sequence(...(options.isAuthority ? [TRUE] : []))
    ),
    extension(SUBJECT_KEY_ID, false, der(0x04, keyId(options.publicKey))),
    extension(
      AUTHORITY_KEY_ID,
      false,
      sequence(der(0x80, keyId(options.issuerKey)))
    ),
    ...(options.dnsNames.length
      ? [
          extension(
            SUBJECT_ALT_NAME,
            false,
            sequence(
              ...options.dnsNames.map((name) => der(0x82, Buffer.from(name)))
            )
          ),
        ]
      : []),
  ];

  const tbs = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, serial),
    ECDSA_SHA256,
    distinguishedName(options.issuer),
    sequence(
      utcTime(new Date(Date.now() - day)),
      utcTime(new Date(Date.now() + day))
    ),
    distinguishedName(options.subject),
    options.publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, sequence(...extensions))
  );
  const signature = sign('sha256', tbs, options.signingKey);
  const whole = sequence(
    tbs,
    ECDSA_SHA256,
    der(0x03, Buffer.from([0]), signature)
  );

  return new X509Certificate(whole).toString();
}

const keyPair = () => generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

export function createAuthority(commonName: string): Authority {
  const ca = keyPair();
  return {
    cert: certificate({
      subject: commonName,
      issuer: commonName,
      publicKey: ca.publicKey,
      signingKey: ca.privateKey,
      issuerKey: ca.publicKey,
      isAuthority: true,
      dnsNames: [],
    }),
    issue: (subject, dnsNames) => {
      const leaf = keyPair();
      return {
        cert: certificate({
          subject,
          issuer: commonName,
          publicKey: leaf.publicKey,
          signingKey: ca.privateKey,
          issuerKey: ca.publicKey,
          isAuthority: false,
          dnsNames,
        }),
        key: leaf.privateKey
          .export({ type: 'pkcs8', format: 'pem' })
          .toString(),
      };
    },
  };
}
