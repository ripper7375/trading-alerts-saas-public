/**
 * UB-4a: the appeal routes through a real Nest HTTP pipeline, with the service's validation pipe
 * and exception filter and the REAL ticket guard. A suspended person has no session: only an
 * appeal ticket opens these routes (order UB-4, UB4-3).
 *
 * The literals below (header, audience, issuer, claim names, lifetime) are the contract with the
 * web app, which signs the ticket. Change them on both sides or not at all.
 */

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';
import jwt, { type SignOptions } from 'jsonwebtoken';
import request from 'supertest';

import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';

import { AppealController } from './appeal.controller';
import { AppealService } from './appeal.service';

const HEADER = 'x-ban-appeal-ticket';
const BASE = '/internal/user-ban/appeal';
const MESSAGE = 'I believe this was a mistake, please look again.';

const master = (fill: number): string =>
  Buffer.alloc(32, fill).toString('base64');
const KEYRING = JSON.stringify({ active: 'k1', keys: { k1: master(1) } });
const OTHER_KEYRING = JSON.stringify({ active: 'k1', keys: { k1: master(2) } });

interface TicketOptions {
  keyring?: string;
  claims?: Record<string, unknown>;
  sign?: Partial<SignOptions>;
}

function ticket(options: TicketOptions = {}): string {
  const key = parseKeyring({
    UB_KEYRING: options.keyring ?? KEYRING,
  }).derive('ticket');
  return jwt.sign({ case: 'case-1', ...options.claims }, key, {
    algorithm: 'HS256',
    keyid: 'k1',
    issuer: 'davintrade-web',
    audience: 'davintrade:ban-appeal',
    subject: 'u1',
    jwtid: 'jti-1',
    expiresIn: 1800,
    ...options.sign,
  });
}

describe('AppealController (appeal ticket)', () => {
  let app: INestApplication;
  const original = process.env['UB_KEYRING'];
  const answer = { ref: 'BC-ABC123', state: 'none' };
  const service = {
    status: jest.fn(),
    submit: jest.fn(),
    addendum: jest.fn(),
  };

  const read = (token?: string) => {
    const call = request(app.getHttpServer()).get(`${BASE}/status`);
    return token === undefined ? call : call.set(HEADER, token);
  };

  const send = (path: string, body: object, token: string = ticket()) =>
    request(app.getHttpServer())
      .post(`${BASE}${path}`)
      .set(HEADER, token)
      .send(body);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AppealController],
      providers: [{ provide: AppealService, useValue: service }],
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
    await app?.close();
    process.env['UB_KEYRING'] = original;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env['UB_KEYRING'] = KEYRING;
    service.status.mockResolvedValue(answer);
    service.submit.mockResolvedValue(answer);
    service.addendum.mockResolvedValue(answer);
  });

  describe('the ticket', () => {
    it('opens the status of the account and case it names', async () => {
      const response = await read(ticket());

      expect(response.status).toBe(200);
      expect(response.body).toEqual(answer);
      expect(service.status).toHaveBeenCalledWith({
        userId: 'u1',
        caseId: 'case-1',
      });
    });

    it.each<[string, () => string]>([
      ['nothing', () => ''],
      ['not a token', () => 'not-a-token'],
      ['another key', () => ticket({ keyring: OTHER_KEYRING })],
      ['an unknown key id', () => ticket({ sign: { keyid: 'k9' } })],
      ['another audience', () => ticket({ sign: { audience: 'somewhere' } })],
      ['another issuer', () => ticket({ sign: { issuer: 'somewhere' } })],
      ['no case', () => ticket({ claims: { case: '' } })],
      [
        'a life longer than 30 minutes',
        () => ticket({ sign: { expiresIn: 3600 } }),
      ],
      [
        'an expired ticket',
        () =>
          ticket({
            claims: { iat: Math.floor(Date.now() / 1000) - 3600 },
            sign: { expiresIn: 60 },
          }),
      ],
      [
        'an unsigned token',
        () =>
          jwt.sign({ case: 'case-1' }, '', {
            algorithm: 'none',
            keyid: 'k1',
            issuer: 'davintrade-web',
            audience: 'davintrade:ban-appeal',
            subject: 'u1',
            expiresIn: 1800,
          }),
      ],
    ])('refuses %s', async (_name, token) => {
      const response = await read(token());

      expect(response.status).toBe(400);
      expect(JSON.stringify(response.body)).toContain('APPEAL_INVALID');
      expect(service.status).not.toHaveBeenCalled();
    });

    it('is read from its own header only, never from a bearer token', async () => {
      const response = await request(app.getHttpServer())
        .get(`${BASE}/status`)
        .set('Authorization', `Bearer ${ticket()}`);

      expect(response.status).toBe(400);
      expect(service.status).not.toHaveBeenCalled();
    });

    it.each([
      ['unset', undefined],
      ['not a key ring', '{"active":"k1"}'],
    ])('answers 503 while UB_KEYRING is %s', async (_name, value) => {
      const token = ticket();
      if (value === undefined) delete process.env['UB_KEYRING'];
      else process.env['UB_KEYRING'] = value;

      const response = await read(token);

      expect(response.status).toBe(503);
      expect(JSON.stringify(response.body)).toContain('APPEAL_UNAVAILABLE');
      expect(service.status).not.toHaveBeenCalled();
    });
  });

  describe('the bodies', () => {
    it('cleans the message and passes on the code and the language', async () => {
      const response = await send('', {
        message: `  ${MESSAGE}\r\nSecond‮ line\u0000.  `,
        code: '123456',
        locale: 'pt-BR',
      });

      expect(response.status).toBe(200);
      expect(service.submit).toHaveBeenCalledWith(
        { userId: 'u1', caseId: 'case-1' },
        {
          message: `${MESSAGE}\nSecond line.`,
          code: '123456',
          locale: 'pt-BR',
        }
      );
    });

    it('adds a note', async () => {
      const response = await send('/addendum', { message: MESSAGE });

      expect(response.status).toBe(200);
      expect(service.addendum).toHaveBeenCalledWith(
        { userId: 'u1', caseId: 'case-1' },
        { message: MESSAGE }
      );
    });

    it.each<[string, Record<string, unknown>]>([
      ['no message', {}],
      ['19 characters', { message: 'a'.repeat(19) }],
      ['2001 characters', { message: 'a'.repeat(2001) }],
      // Twenty characters as sent, none of them left after cleaning.
      ['only control characters', { message: '\u0001'.repeat(40) }],
      ['a code that is not six digits', { message: MESSAGE, code: '12345' }],
      ['a language that is not a locale', { message: MESSAGE, locale: 'x/y' }],
      ['a user id of its own', { message: MESSAGE, userId: 'u2' }],
      ['a case of its own', { message: MESSAGE, caseId: 'case-9' }],
    ])('refuses %s', async (_name, body) => {
      const response = await send('', body);

      expect(response.status).toBe(400);
      expect(service.submit).not.toHaveBeenCalled();
    });

    it('takes 20 and 2000 characters', async () => {
      await send('', { message: 'a'.repeat(20) }).expect(200);
      await send('', { message: 'a'.repeat(2000) }).expect(200);
    });
  });
});
