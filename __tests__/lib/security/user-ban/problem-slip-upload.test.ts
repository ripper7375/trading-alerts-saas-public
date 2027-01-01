/**
 * @jest-environment node
 */
/**
 * UB-6b: the file of a problem-case slip is looked at, and the upload is answered as before.
 */

const mockSession = jest.fn();
jest.mock('server-only', () => ({}));
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: async () => ({ success: true, limit: 5, remaining: 4 }),
}));
const mockAttach = jest.fn();
jest.mock('@/lib/reseller/problem-slips', () => ({
  attachSlip: (...a: unknown[]) => mockAttach(...a),
}));
const mockReportUpload = jest.fn();
const mockReportAttempt = jest.fn();
jest.mock('@/lib/security/user-ban/upload-signal', () => ({
  reportUpload: (...a: unknown[]) => mockReportUpload(...a),
  reportUploadAttempt: (...a: unknown[]) => mockReportAttempt(...a),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/reseller/problem-cases/[caseId]/slip/route';

function upload(consent = 'true') {
  const form = new FormData();
  form.set(
    'file',
    new File(['<?php echo 1;'], 'slip.jpg', { type: 'image/jpeg' })
  );
  form.set('consent', consent);
  return POST(
    new NextRequest('http://localhost/api/reseller/problem-cases/case-1/slip', {
      method: 'POST',
      body: form,
    }),
    { params: Promise.resolve({ caseId: 'case-1' }) }
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSession.mockResolvedValue({ user: { id: 'user-1', role: 'USER' } });
});

it('hands the same bytes to the check and to the service', async () => {
  const response = await upload();
  expect(response.status).toBe(201);
  const [report] = mockReportUpload.mock.calls[0]!;
  expect(report).toMatchObject({
    userId: 'user-1',
    role: 'USER',
    file: { name: 'slip.jpg', type: 'image/jpeg' },
  });
  expect(report.file.bytes).toBe(mockAttach.mock.calls[0]![0].bytes);
});

it('looks at nothing when the upload is refused before the file is read', async () => {
  expect((await upload('no')).status).toBe(400);
  mockSession.mockResolvedValue(null);
  expect((await upload()).status).toBe(401);
  expect(mockReportUpload).not.toHaveBeenCalled();
});

it('counts every file it is sent, once, before it is read', async () => {
  expect((await upload()).status).toBe(201);
  expect((await upload('no')).status).toBe(400);
  expect(mockReportAttempt.mock.calls).toEqual([
    [expect.objectContaining({ userId: 'user-1', role: 'USER' })],
    [expect.objectContaining({ userId: 'user-1', role: 'USER' })],
  ]);
});

it('counts nothing for a caller who is not signed in', async () => {
  mockSession.mockResolvedValue(null);
  expect((await upload()).status).toBe(401);
  expect(mockReportAttempt).not.toHaveBeenCalled();
});
