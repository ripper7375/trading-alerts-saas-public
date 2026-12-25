/**
 * @jest-environment node
 */

/** GET /api/reseller/claims: the signed-in buyer's registered codes. */

const mockSession = jest.fn();
const mockList = jest.fn();
const mockActivate = jest.fn();

jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('@/lib/reseller/claims', () => ({
  listClaimsForUser: (...a: unknown[]) => mockList(...a),
}));
jest.mock('@/lib/reseller/activation', () => ({
  activateClaimsForUser: (...a: unknown[]) => mockActivate(...a),
}));

import { GET } from '@/app/api/reseller/claims/route';

beforeEach(() => {
  jest.resetAllMocks();
  mockSession.mockResolvedValue({ user: { id: 'u1' } });
  mockList.mockResolvedValue([{ codeId: 'code-1' }]);
  mockActivate.mockResolvedValue({ activated: 0, blocked: 0 });
});

describe('GET /api/reseller/claims', () => {
  it('answers 401 signed out', async () => {
    mockSession.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('activates anything due first, then lists, uncached', async () => {
    const order: string[] = [];
    mockActivate.mockImplementation(async () => {
      order.push('activate');
      return { activated: 1, blocked: 0 };
    });
    mockList.mockImplementation(async () => {
      order.push('list');
      return [{ codeId: 'code-1' }];
    });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      claims: [{ codeId: 'code-1' }],
      activated: 1,
    });
    expect(order).toEqual(['activate', 'list']);
    expect(mockActivate).toHaveBeenCalledWith('u1');
  });

  it('still lists when the activation fails', async () => {
    mockActivate.mockRejectedValue(new Error('db'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await GET()).status).toBe(200);
    log.mockRestore();
  });
});
