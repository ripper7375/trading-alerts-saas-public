/**
 * UB-2b: the internal endpoints through a real Nest HTTP pipeline, with the same validation pipe
 * and exception filter as the service. Only the holder of the service token reaches them.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';

import { UserBanController } from './user-ban.controller';
import { UserBanService } from './user-ban.service';

const TOKEN = 'svc-token-for-tests';

describe('UserBanController (internal endpoints)', () => {
  let app: INestApplication;
  const originalToken = process.env['SVC_TOKEN'];
  const service = {
    manualBan: jest.fn(),
    unban: jest.fn(),
    terminate: jest.fn(),
    undoTerminate: jest.fn(),
  };

  const post = (path: string, body: object, token: string | null = TOKEN) => {
    const call = request(app.getHttpServer()).post(path).send(body);
    return token === null ? call : call.set('Authorization', `Bearer ${token}`);
  };

  beforeAll(async () => {
    process.env['SVC_TOKEN'] = TOKEN;
    const moduleRef = await Test.createTestingModule({
      controllers: [UserBanController],
      providers: [{ provide: UserBanService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      })
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (originalToken === undefined) delete process.env['SVC_TOKEN'];
    else process.env['SVC_TOKEN'] = originalToken;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service.manualBan.mockResolvedValue({
      outcome: 'banned',
      caseRef: 'BC-ABC123',
      gate: 'synced',
    });
  });

  const ban = { userId: 'u1', adminId: 'admin1', reason: 'SQL probing' };
  const unban = { caseRef: 'BC-ABC123', adminId: 'admin1' };
  const terminate = {
    ...unban,
    reason: 'repeated attacks',
    confirmation: 'TERMINATE BC-ABC123',
    stepUpToken: 'proof',
  };
  const undo = { ...unban, stepUpToken: 'proof' };

  it.each([
    ['/internal/user-ban/ban', ban],
    ['/internal/user-ban/unban', unban],
    ['/internal/user-ban/terminate', terminate],
    ['/internal/user-ban/undo-terminate', undo],
  ])('%s refuses a missing or wrong token', async (path, body) => {
    await post(path, body, null).expect(401);
    await post(path, body, 'wrong').expect(401);

    expect(service.manualBan).not.toHaveBeenCalled();
    expect(service.unban).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
    expect(service.undoTerminate).not.toHaveBeenCalled();
  });

  it('bans and returns the case reference', async () => {
    const response = await post('/internal/user-ban/ban', ban).expect(200);

    expect(response.body).toEqual({
      outcome: 'banned',
      caseRef: 'BC-ABC123',
      gate: 'synced',
    });
    expect(service.manualBan).toHaveBeenCalledWith(ban);
  });

  it('passes unban, terminate and undo to the service', async () => {
    service.unban.mockResolvedValue({ outcome: 'unbanned' });
    service.terminate.mockResolvedValue({ outcome: 'terminated' });
    service.undoTerminate.mockResolvedValue({ outcome: 'restored_to_banned' });

    await post('/internal/user-ban/unban', unban).expect(200);
    await post('/internal/user-ban/terminate', terminate).expect(200);
    await post('/internal/user-ban/undo-terminate', undo).expect(200);

    expect(service.unban).toHaveBeenCalledWith(unban);
    expect(service.terminate).toHaveBeenCalledWith(terminate);
    expect(service.undoTerminate).toHaveBeenCalledWith(undo);
  });

  it('lets the service answer a missing step-up proof', async () => {
    service.terminate.mockResolvedValue({ outcome: 'terminated' });
    const { stepUpToken: _omitted, ...without } = terminate;

    await post('/internal/user-ban/terminate', without).expect(200);

    expect(service.terminate).toHaveBeenCalledWith(without);
  });

  it.each([
    ['no user', { adminId: 'a', reason: 'SQL probing' }],
    ['no admin', { userId: 'u1', reason: 'SQL probing' }],
    ['no reason', { userId: 'u1', adminId: 'a' }],
    ['an unknown field', { ...ban, trigger: 'AUTO_CRITICAL' }],
  ])('rejects a ban with %s', async (_name, body) => {
    await post('/internal/user-ban/ban', body).expect(400);
    expect(service.manualBan).not.toHaveBeenCalled();
  });

  it('rejects a case reference that is not one', async () => {
    await post('/internal/user-ban/unban', {
      ...unban,
      caseRef: "x' OR 1=1",
    }).expect(400);
    expect(service.unban).not.toHaveBeenCalled();
  });
});
