/**
 * putPrivateObject and getSignedObjectUrl (lib/storage/r2.ts), added for the
 * payment slips of WP-B2/B3. The AWS SDK is replaced by factories: what is
 * tested is what this code asks of it.
 */

const mockSend = jest.fn();
const mockGetSignedUrl = jest.fn();

class MockPutObjectCommand {
  constructor(public readonly input: Record<string, unknown>) {}
}
class MockGetObjectCommand {
  constructor(public readonly input: Record<string, unknown>) {}
}

jest.mock('@aws-sdk/client-s3', () => ({
  __esModule: true,
  S3Client: function MockS3Client() {
    return { send: (...args: unknown[]) => mockSend(...args) };
  },
  HeadObjectCommand: class {},
  PutObjectCommand: MockPutObjectCommand,
  GetObjectCommand: MockGetObjectCommand,
}));
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  __esModule: true,
  getSignedUrl: (...args: unknown[]) => mockGetSignedUrl(...args),
}));

const ORIGINAL_ENV = { ...process.env };

async function load() {
  jest.resetModules();
  return import('@/lib/storage/r2');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSend.mockReset().mockResolvedValue({});
  process.env['R2_ACCOUNT_ID'] = 'acct';
  process.env['R2_ACCESS_KEY_ID'] = 'key-id';
  process.env['R2_SECRET_ACCESS_KEY'] = 'not-a-real-secret';
  process.env['R2_BUCKET'] = 'test-bucket';
});
afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('putPrivateObject', () => {
  it('puts the bytes under the key, in the private bucket, with the verified content type', async () => {
    const { putPrivateObject } = await load();
    const body = new Uint8Array([1, 2, 3]);

    await putPrivateObject({
      key: 'transfer-slips/o1/abc.jpg',
      body,
      contentType: 'image/jpeg',
    });

    const command = mockSend.mock.calls[0]![0] as MockPutObjectCommand;
    expect(command).toBeInstanceOf(MockPutObjectCommand);
    expect(command.input).toEqual({
      Bucket: 'test-bucket',
      Key: 'transfer-slips/o1/abc.jpg',
      Body: body,
      ContentType: 'image/jpeg',
    });
  });

  it('sets no public ACL', async () => {
    const { putPrivateObject } = await load();
    await putPrivateObject({
      key: 'k',
      body: new Uint8Array(1),
      contentType: 'image/png',
    });
    expect(
      (mockSend.mock.calls[0]![0] as MockPutObjectCommand).input
    ).not.toHaveProperty('ACL');
  });

  it('lets a storage failure through, so the caller does not move the order on', async () => {
    mockSend.mockRejectedValue(new Error('R2 down'));
    const { putPrivateObject } = await load();
    await expect(
      putPrivateObject({
        key: 'k',
        body: new Uint8Array(1),
        contentType: 'image/png',
      })
    ).rejects.toThrow('R2 down');
  });

  it('fails clearly when the bucket is not configured', async () => {
    delete process.env['R2_BUCKET'];
    const { putPrivateObject } = await load();
    await expect(
      putPrivateObject({
        key: 'k',
        body: new Uint8Array(1),
        contentType: 'image/png',
      })
    ).rejects.toThrow(/R2_BUCKET/);
  });
});

describe('getSignedObjectUrl', () => {
  it('signs a GET for the key with the short default lifetime', async () => {
    mockGetSignedUrl.mockResolvedValue('https://signed.example/slip');
    const { getSignedObjectUrl } = await load();

    await expect(getSignedObjectUrl('transfer-slips/o1/abc.jpg')).resolves.toBe(
      'https://signed.example/slip'
    );

    const [, command, options] = mockGetSignedUrl.mock.calls[0]!;
    expect((command as MockGetObjectCommand).input).toEqual({
      Bucket: 'test-bucket',
      Key: 'transfer-slips/o1/abc.jpg',
    });
    expect(options).toEqual({ expiresIn: 60 });
  });
});
