/**
 * @jest-environment node
 */

/**
 * The third R2 store, `remittance` (Milestone 3): its own bucket and token, never those of the
 * other two stores, no fallback; and `putPrivateObject` still writes to `main` without a store.
 */

jest.mock('server-only', () => ({}));

const mockSend = jest.fn();
const mockClients: Array<{ credentials: { accessKeyId: string } }> = [];

class MockPutObjectCommand {
  constructor(public readonly input: Record<string, unknown>) {}
}
class MockDeleteObjectCommand {
  constructor(public readonly input: Record<string, unknown>) {}
}

jest.mock('@aws-sdk/client-s3', () => ({
  __esModule: true,
  S3Client: function MockS3Client(config: {
    credentials: { accessKeyId: string };
  }) {
    mockClients.push(config);
    return {
      send: (command: unknown) => mockSend(command, config.credentials),
    };
  },
  PutObjectCommand: MockPutObjectCommand,
  DeleteObjectCommand: MockDeleteObjectCommand,
  GetObjectCommand: class {},
  HeadObjectCommand: class {},
}));
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  __esModule: true,
  getSignedUrl: jest.fn(),
}));

const ORIGINAL_ENV = { ...process.env };

async function load() {
  jest.resetModules();
  return import('@/lib/storage/r2');
}

beforeEach(() => {
  mockSend.mockReset().mockResolvedValue({});
  mockClients.length = 0;
  Object.assign(process.env, {
    R2_ACCOUNT_ID: 'acct',
    R2_ACCESS_KEY_ID: 'main-key',
    R2_SECRET_ACCESS_KEY: 'x',
    R2_BUCKET: 'main-bucket',
    R2_RESELLER_BUCKET: 'evidence-bucket',
    R2_RESELLER_ACCESS_KEY_ID: 'evidence-key',
    R2_RESELLER_SECRET_ACCESS_KEY: 'x',
    R2_REMITTANCE_BUCKET: 'remittance-bucket',
    R2_REMITTANCE_ACCESS_KEY_ID: 'remittance-key',
    R2_REMITTANCE_SECRET_ACCESS_KEY: 'x',
  });
});
afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

const object = {
  key: 'remittance-kyc/a1/id.pdf',
  body: new Uint8Array([1]),
  contentType: 'application/pdf',
};

const sentTo = () => ({
  bucket: (mockSend.mock.calls[0]![0] as MockPutObjectCommand).input['Bucket'],
  token: (mockSend.mock.calls[0]![1] as { accessKeyId: string }).accessKeyId,
});

describe('the remittance store', () => {
  it('writes to its own bucket with its own token', async () => {
    const { putPrivateObject, remittanceStorageConfigured } = await load();

    await putPrivateObject(object, { store: 'remittance' });

    expect(remittanceStorageConfigured()).toBe(true);
    expect(sentTo()).toEqual({
      bucket: 'remittance-bucket',
      token: 'remittance-key',
    });
  });

  it.each([
    [undefined, 'main-bucket', 'main-key'],
    ['main', 'main-bucket', 'main-key'],
    ['evidence', 'evidence-bucket', 'evidence-key'],
  ] as const)(
    'leaves the other stores alone (store %p)',
    async (store, bucket, token) => {
      const { putPrivateObject } = await load();

      await putPrivateObject(object, store ? { store } : undefined);

      expect(sentTo()).toEqual({ bucket, token });
    }
  );

  it('deletes only from the store it is given', async () => {
    const { deleteObject } = await load();

    await deleteObject('k', { store: 'remittance' });

    expect(
      (mockSend.mock.calls[0]![0] as MockDeleteObjectCommand).input
    ).toEqual({ Bucket: 'remittance-bucket', Key: 'k' });
  });

  it.each([
    ['R2_REMITTANCE_BUCKET', 'main-bucket', /R2_BUCKET bucket/],
    ['R2_REMITTANCE_BUCKET', 'evidence-bucket', /R2_RESELLER_BUCKET bucket/],
    ['R2_REMITTANCE_ACCESS_KEY_ID', 'main-key', /not R2_ACCESS_KEY_ID/],
    [
      'R2_REMITTANCE_ACCESS_KEY_ID',
      'evidence-key',
      /not R2_RESELLER_ACCESS_KEY_ID/,
    ],
  ])('refuses %s = %s', async (name, value, message) => {
    process.env[name] = value;
    const { putPrivateObject, remittanceStorageConfigured } = await load();

    expect(remittanceStorageConfigured()).toBe(false);
    await expect(
      putPrivateObject(object, { store: 'remittance' })
    ).rejects.toThrow(message);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it.each([
    'R2_REMITTANCE_BUCKET',
    'R2_REMITTANCE_ACCESS_KEY_ID',
    'R2_REMITTANCE_SECRET_ACCESS_KEY',
  ])('throws with %s unset, and never falls back', async (name) => {
    delete process.env[name];
    const { putPrivateObject } = await load();

    await expect(
      putPrivateObject(object, { store: 'remittance' })
    ).rejects.toThrow(name);
    expect(mockSend).not.toHaveBeenCalled();
  });
});
