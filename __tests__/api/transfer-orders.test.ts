/**
 * @jest-environment node
 */

/**
 * WP-B2: the transfer order routes.
 *
 *   POST /api/payments/transfer/orders                      create (or return the open) order
 *   GET  /api/payments/transfer/orders/{reference}          the owner's order
 *   POST /api/payments/transfer/orders/{reference}/slip     upload the slip (multipart)
 *
 * Every route answers a plain 404 to anyone who may not use bank transfer
 * (flag off, not Thai, not configured, not eligible) and to anyone who does not
 * own the order, so the rules and other people's orders cannot be probed.
 */

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockAvailable = jest.fn();
jest.mock('@/lib/transfer/availability', () => ({
  __esModule: true,
  isTransferAvailable: (...a: unknown[]) => mockAvailable(...a),
}));

const mockCreate = jest.fn();
const mockGetOrder = jest.fn();
const mockAttach = jest.fn();
jest.mock('@/lib/transfer/orders', () => ({
  __esModule: true,
  ...jest.requireActual('@/lib/transfer/orders'),
  createTransferOrder: (...a: unknown[]) => mockCreate(...a),
  getOrderForOwner: (...a: unknown[]) => mockGetOrder(...a),
  attachSlip: (...a: unknown[]) => mockAttach(...a),
}));

const mockReportUpload = jest.fn();
const mockReportAttempt = jest.fn();
jest.mock('@/lib/security/user-ban/upload-signal', () => ({
  reportUpload: (...a: unknown[]) => mockReportUpload(...a),
  reportUploadAttempt: (...a: unknown[]) => mockReportAttempt(...a),
}));

const mockNotify = jest.fn();
jest.mock('@/lib/transfer/notify-admin', () => ({
  __esModule: true,
  notifyAdminOfSlip: (...a: unknown[]) => mockNotify(...a),
}));

const mockRateTable = jest.fn();
jest.mock('@/lib/fx/usd-rates', () => ({
  __esModule: true,
  getUsdRateTable: (...a: unknown[]) => mockRateTable(...a),
}));

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { NextRequest } from 'next/server';

import { GET as getOrder } from '@/app/api/payments/transfer/orders/[reference]/route';
import { POST as postSlip } from '@/app/api/payments/transfer/orders/[reference]/slip/route';
import { GET as getAvailable } from '@/app/api/payments/transfer/route';
import { POST as postOrder } from '@/app/api/payments/transfer/orders/route';

const ENV = {
  TH_TRANSFER_ENABLED: 'true',
  TH_TRANSFER_PROMPTPAY_ID: '0812345678',
  TH_TRANSFER_PAYEE_NAME: 'Payee Name',
};
const original: Record<string, string | undefined> = {};
const NOW = new Date();
const ORDER = {
  id: 'ord-1',
  reference: 'DT23456789AB',
  userId: 'user-1',
  planType: 'FOUR_MONTH',
  priceUsd: 95,
  amountThb: 3325,
  fxRate: 35,
  fxAsOf: NOW,
  expiresAt: new Date(NOW.getTime() + 48 * 3600 * 1000),
  status: 'AWAITING_SLIP',
  payeeNameShown: 'Payee Name',
  slipKey: null,
  submittedAt: null,
};
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(60, 3),
]);

function request(
  url: string,
  init: {
    method?: string;
    body?: BodyInit;
    headers?: Record<string, string>;
  } = {}
) {
  return new NextRequest(`https://app.example.com${url}`, {
    method: init.method ?? 'GET',
    body: init.body,
    headers: { 'x-vercel-ip-country': 'TH', ...init.headers },
  });
}
const params = (reference = 'DT23456789AB') => ({
  params: Promise.resolve({ reference }),
});

beforeEach(() => {
  jest.clearAllMocks();
  for (const [name, value] of Object.entries(ENV)) {
    original[name] = process.env[name];
    process.env[name] = value;
  }
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockAvailable.mockResolvedValue(true);
  mockRateTable.mockResolvedValue({
    source: 'live',
    fetchedAt: NOW.toISOString(),
    rates: { THB: 35 },
  });
  mockCreate.mockResolvedValue({ ok: true, created: true, order: ORDER });
  mockGetOrder.mockResolvedValue(ORDER);
  mockAttach.mockResolvedValue({ ok: true });
});
afterEach(() => {
  for (const name of Object.keys(ENV)) {
    if (original[name] === undefined) delete process.env[name];
    else process.env[name] = original[name];
  }
});

const json = (planType: unknown) =>
  request('/api/payments/transfer/orders', {
    method: 'POST',
    body: JSON.stringify({ planType }),
    headers: { 'content-type': 'application/json' },
  });

describe('GET /api/payments/transfer', () => {
  it('answers available: true or false, never a reason, never cached', async () => {
    const yes = await getAvailable(request('/api/payments/transfer'));
    expect(await yes.json()).toEqual({ available: true });
    expect(yes.headers.get('cache-control')).toMatch(/no-store/);

    mockAvailable.mockResolvedValue(false);
    expect(
      await (await getAvailable(request('/api/payments/transfer'))).json()
    ).toEqual({
      available: false,
    });
  });

  it('answers available: false, not an error, when signed out', async () => {
    mockGetServerSession.mockResolvedValue(null);
    const response = await getAvailable(request('/api/payments/transfer'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: false });
    expect(mockAvailable).not.toHaveBeenCalled();
  });
});

describe('POST /api/payments/transfer/orders', () => {
  it('is 401 when signed out', async () => {
    mockGetServerSession.mockResolvedValue(null);
    expect((await postOrder(json('FOUR_MONTH'))).status).toBe(401);
  });

  it('is a plain 404 when bank transfer is not available to this visitor', async () => {
    mockAvailable.mockResolvedValue(false);
    const response = await postOrder(json('FOUR_MONTH'));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found' });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockRateTable).not.toHaveBeenCalled();
  });

  it('creates the order from a FRESH rate table and returns the customer view', async () => {
    const response = await postOrder(json('FOUR_MONTH'));

    expect(response.status).toBe(201);
    expect(mockRateTable).toHaveBeenCalledWith({ fresh: true });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        planType: 'FOUR_MONTH',
        country: 'TH',
      })
    );
    const body = await response.json();
    expect(body).toMatchObject({
      reference: 'DT23456789AB',
      amountThb: 3325,
      notice: { seller: 'DavinTrade App', payeeName: 'Payee Name' },
    });
    expect(body.qrPayload).toMatch(/^000201/);
    expect(JSON.stringify(body)).not.toContain('user-1');
  });

  it('is 200, not 201, when it returns an order that was already open', async () => {
    mockCreate.mockResolvedValue({ ok: true, created: false, order: ORDER });
    expect((await postOrder(json('FOUR_MONTH'))).status).toBe(200);
  });

  it.each([
    ['PLAN_NOT_AVAILABLE', 400],
    ['NO_LIVE_RATE', 503],
    ['ORDER_IN_REVIEW', 409],
  ])('maps %s to %i with a code and no detail', async (reason, status) => {
    mockCreate.mockResolvedValue({ ok: false, reason });
    const response = await postOrder(json('FOUR_MONTH'));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: reason });
  });

  it('is 400 for a body that is not JSON or names no plan', async () => {
    expect(
      (
        await postOrder(
          request('/api/payments/transfer/orders', {
            method: 'POST',
            body: 'x',
          })
        )
      ).status
    ).toBe(400);
    expect((await postOrder(json(undefined))).status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('is never cached', async () => {
    expect(
      (await postOrder(json('FOUR_MONTH'))).headers.get('cache-control')
    ).toMatch(/no-store/);
  });
});

describe('GET /api/payments/transfer/orders/{reference}', () => {
  const get = () =>
    getOrder(request('/api/payments/transfer/orders/DT23456789AB'), params());

  it('returns the owner their order, with the QR while it waits for a slip', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      reference: 'DT23456789AB',
      status: 'AWAITING_SLIP',
    });
    expect(mockGetOrder).toHaveBeenCalledWith('DT23456789AB', 'user-1');
  });

  it('is 401 when signed out', async () => {
    mockGetServerSession.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });

  it("is a plain 404 for someone else's or an unknown order", async () => {
    mockGetOrder.mockResolvedValue(null);
    const response = await get();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found' });
  });

  it('is a plain 404 when bank transfer is not available to this visitor, and reads no order', async () => {
    mockAvailable.mockResolvedValue(false);
    expect((await get()).status).toBe(404);
    expect(mockGetOrder).not.toHaveBeenCalled();
  });

  it('is never cached', async () => {
    expect((await get()).headers.get('cache-control')).toMatch(/no-store/);
  });
});

describe('POST /api/payments/transfer/orders/{reference}/slip', () => {
  function upload(
    patch: { file?: File | string | null; consent?: string | null } = {}
  ) {
    const form = new FormData();
    const file =
      patch.file === undefined
        ? new File([JPEG], 'slip.jpg', { type: 'image/jpeg' })
        : patch.file;
    if (file !== null) form.set('file', file);
    const consent = patch.consent === undefined ? 'true' : patch.consent;
    if (consent !== null) form.set('consent', consent);
    return postSlip(
      request('/api/payments/transfer/orders/DT23456789AB/slip', {
        method: 'POST',
        body: form,
      }),
      params()
    );
  }

  it('hands the bytes and the consent to the service and answers 204', async () => {
    const response = await upload();
    expect(response.status).toBe(204);
    // The operator is told (WP-B3); only for a slip that was accepted.
    expect(mockNotify).toHaveBeenCalledWith('DT23456789AB');
    const call = mockAttach.mock.calls[0]![0];
    expect(call).toMatchObject({
      reference: 'DT23456789AB',
      userId: 'user-1',
      consent: true,
    });
    expect(Buffer.from(call.bytes)).toEqual(JPEG);
  });

  it('has the file looked at, with the account, its role and what was sent', async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', role: 'USER' },
    });
    await upload();
    expect(mockReportUpload).toHaveBeenCalledTimes(1);
    const [report] = mockReportUpload.mock.calls[0]!;
    expect(report).toMatchObject({
      userId: 'user-1',
      role: 'USER',
      file: { name: 'slip.jpg', type: 'image/jpeg' },
    });
    expect(Buffer.from(report.file.bytes)).toEqual(JPEG);
  });

  it('is 401 when signed out, and a plain 404 when bank transfer is not available', async () => {
    mockGetServerSession.mockResolvedValue(null);
    expect((await upload()).status).toBe(401);
    mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockAvailable.mockResolvedValue(false);
    expect((await upload()).status).toBe(404);
    expect(mockAttach).not.toHaveBeenCalled();
    expect(mockReportAttempt).not.toHaveBeenCalled();
  });

  it('counts every file it is sent, once, also one it refuses for its size', async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', role: 'USER' },
    });
    await upload();
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'big.jpg');
    await upload({ file: big });
    await upload({ file: null });
    expect(mockReportAttempt.mock.calls).toEqual([
      [expect.objectContaining({ userId: 'user-1', role: 'USER' })],
      [expect.objectContaining({ userId: 'user-1', role: 'USER' })],
    ]);
  });

  it('is 400 with no file, or a file field that is only text', async () => {
    expect((await upload({ file: null })).status).toBe(400);
    expect((await upload({ file: 'text' })).status).toBe(400);
    expect(mockAttach).not.toHaveBeenCalled();
  });

  it('refuses an upload over 4 MB by its declared size, before reading it', async () => {
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'big.jpg', {
      type: 'image/jpeg',
    });
    const response = await upload({ file: big });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ code: 'TOO_LARGE' });
    expect(mockAttach).not.toHaveBeenCalled();
  });

  it('passes consent as false unless the field is exactly "true"', async () => {
    await upload({ consent: 'yes' });
    expect(mockAttach.mock.calls[0]![0].consent).toBe(false);
    await upload({ consent: null });
    expect(mockAttach.mock.calls[1]![0].consent).toBe(false);
  });

  it.each([
    ['CONSENT_REQUIRED', 400],
    ['NOT_AN_IMAGE', 415],
    ['TOO_LARGE', 413],
    ['NOT_FOUND', 404],
    ['NOT_OPEN', 409],
    ['SLIP_REUSED', 409],
  ])('maps %s to %i', async (reason, status) => {
    mockAttach.mockResolvedValue({ ok: false, reason });
    const response = await upload();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(
      reason === 'NOT_FOUND' ? { error: 'Not found' } : { code: reason }
    );
  });

  it('is never cached', async () => {
    expect((await upload()).headers.get('cache-control')).toMatch(/no-store/);
  });
});
