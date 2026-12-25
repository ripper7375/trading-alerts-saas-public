/**
 * Chart drawings API route tests: what each tier may do.
 *
 * Creating a drawing is PRO only. A FREE account (including an expired PRO)
 * keeps the drawings it already saved: they stay readable, movable and
 * deletable.
 *
 * These cover the route's own handlers. In production the flag forwards to
 * operation-service, whose DrawingsService has the same tests.
 */

jest.mock('next/server', () => ({
  __esModule: true,
  NextResponse: {
    json: (data: unknown, init?: { status?: number }) => ({
      json: async () => data,
      status: init?.status || 200,
    }),
  },
}));

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockPrisma = {
  drawing: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  },
  drawingAlert: { findMany: jest.fn() },
  alert: { deleteMany: jest.fn() },
};
// a getter: the route imports run before `mockPrisma` is assigned
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  get prisma() {
    return mockPrisma;
  },
}));

jest.mock('@/lib/drawing/invalidate', () => ({
  __esModule: true,
  publishAlertsChanged: jest.fn(async () => undefined),
}));

jest.mock('@/lib/operation-service/flags', () => ({
  __esModule: true,
  shouldUseOperationServiceForDrawings: () => false,
}));
jest.mock('@/lib/operation-service/write-routes', () => ({
  __esModule: true,
  forwardRequestToOperationService: jest.fn(),
  OperationServiceError: class OperationServiceError extends Error {},
}));

import type { NextRequest } from 'next/server';

import { DELETE, PATCH } from '@/app/api/drawings/[id]/route';
import { GET, POST } from '@/app/api/drawings/route';

const newDrawing = {
  symbol: 'XAUUSD',
  timeframe: 'M5',
  type: 'HLINE',
  anchors: [{ time: 1000, price: 1900 }],
  style: { color: '#ff0000', lineWidth: 2, lineStyle: 'solid' },
};

const saved = { id: 'drawing-1', userId: 'user-1', ...newDrawing };

function request(body?: unknown): NextRequest {
  return {
    url: 'http://localhost:3000/api/drawings?symbol=XAUUSD&timeframe=M5',
    json: async () => body,
  } as unknown as NextRequest;
}

const item = { params: Promise.resolve({ id: 'drawing-1' }) };

function signedInAs(tier: string | undefined): void {
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1', tier } });
}

describe('/api/drawings by tier', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.drawing.count.mockResolvedValue(0);
    mockPrisma.drawing.create.mockResolvedValue(saved);
    mockPrisma.drawing.findMany.mockResolvedValue([saved]);
    mockPrisma.drawing.findUnique.mockResolvedValue(saved);
    mockPrisma.drawing.update.mockResolvedValue(saved);
    mockPrisma.drawing.delete.mockResolvedValue(saved);
    mockPrisma.drawingAlert.findMany.mockResolvedValue([]);
  });

  describe('POST (create)', () => {
    it.each([
      ['a FREE account', 'FREE'],
      ['a session with no tier', undefined],
    ])('refuses %s, even with no drawing saved', async (_who, tier) => {
      signedInAs(tier);

      const res = await POST(request(newDrawing));

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        success: false,
        error: 'Drawing tools are a PRO feature',
        message:
          'Chart drawing tools are exclusive to the PRO tier. Upgrade to draw on your charts.',
      });
      expect(mockPrisma.drawing.create).not.toHaveBeenCalled();
    });

    it('creates for PRO under the limit', async () => {
      signedInAs('PRO');
      mockPrisma.drawing.count.mockResolvedValue(199);

      const res = await POST(request(newDrawing));

      expect(res.status).toBe(201);
      expect(mockPrisma.drawing.create).toHaveBeenCalledTimes(1);
    });

    it('refuses PRO at the 200 limit', async () => {
      signedInAs('PRO');
      mockPrisma.drawing.count.mockResolvedValue(200);

      const res = await POST(request(newDrawing));

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        success: false,
        error: 'Drawing limit reached',
        message: 'PRO tier allows 200 drawings.',
      });
      expect(mockPrisma.drawing.create).not.toHaveBeenCalled();
    });
  });

  describe('what a FREE account keeps', () => {
    beforeEach(() => signedInAs('FREE'));

    it('lists its saved drawings', async () => {
      const res = await GET(request());

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true, drawings: [saved] });
    });

    it('moves one, sending anchors and style as the web client does', async () => {
      const anchors = [{ time: 2000, price: 1950 }];

      const res = await PATCH(
        request({ anchors, style: newDrawing.style }),
        item
      );

      expect(res.status).toBe(200);
      expect(mockPrisma.drawing.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'drawing-1' },
          data: { anchors, style: newDrawing.style },
        })
      );
    });

    it('deletes one', async () => {
      const res = await DELETE(request(), item);

      expect(res.status).toBe(200);
      expect(mockPrisma.drawing.delete).toHaveBeenCalledWith({
        where: { id: 'drawing-1' },
      });
    });
  });
});
