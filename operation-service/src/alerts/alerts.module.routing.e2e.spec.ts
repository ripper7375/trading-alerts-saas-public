/**
 * The two alerts controllers share the `/alerts` prefix, so `GET /alerts/:id`
 * can swallow `GET /alerts/line` (it did: the line-alert list answered
 * 404 `Alert not found`). The order of `controllers` in `AlertsModule` decides
 * which one wins, so this boots the real module and sends a real request to
 * every route of both controllers.
 *
 * @module alerts/alerts.module.routing.e2e.spec
 */
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AlertsModule } from './alerts.module';
import { AlertsService } from './alerts.service';
import { LineAlertsService } from './line-alerts.service';

const ID = 'cmsa66etf00010fpg4qypdlyx';

/** A service method that says in the response body which method answered. */
const answering = (handler: string) => jest.fn().mockResolvedValue({ handler });

describe('AlertsModule routing (both controllers)', () => {
  const alerts = {
    list: answering('alerts.list'),
    create: answering('alerts.create'),
    getById: answering('alerts.getById'),
    update: answering('alerts.update'),
    remove: answering('alerts.remove'),
  };
  const lineAlerts = {
    list: answering('lineAlerts.list'),
    attach: answering('lineAlerts.attach'),
    update: answering('lineAlerts.update'),
    remove: answering('lineAlerts.remove'),
  };
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AlertsModule],
    })
      .overrideProvider(AlertsService)
      .useValue(alerts)
      .overrideProvider(LineAlertsService)
      .useValue(lineAlerts)
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest<AuthenticatedRequest>().user = {
            id: 'user-1',
            email: 'a@b.com',
            tier: 'PRO',
            role: 'USER',
            isAffiliate: false,
          };
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /alerts/line lists line alerts, not the alert with id "line"', async () => {
    const res = await request(app.getHttpServer()).get(
      '/alerts/line?symbol=XAUUSD&timeframe=M5'
    );

    expect(res.body).toEqual({ handler: 'lineAlerts.list' });
    expect(res.status).toBe(200);
    expect(lineAlerts.list).toHaveBeenCalledWith('user-1', {
      symbol: 'XAUUSD',
      timeframe: 'M5',
    });
    expect(alerts.getById).not.toHaveBeenCalled();
  });

  const newAlert = {
    symbol: 'XAUUSD',
    timeframe: 'M5',
    conditionType: 'price_above',
    targetValue: 2000,
  };
  const newLineAlert = { drawingId: ID, targetLevel: 'line' };
  const pause = { isActive: false };

  it.each([
    {
      method: 'get' as const,
      path: '/alerts?status=active&symbol=XAUUSD',
      status: 200,
      handler: alerts.list,
      args: ['user-1', { status: 'active', symbol: 'XAUUSD' }],
    },
    {
      method: 'post' as const,
      path: '/alerts',
      body: newAlert,
      status: 201,
      handler: alerts.create,
      args: ['user-1', 'PRO', newAlert],
    },
    {
      method: 'get' as const,
      path: `/alerts/${ID}`,
      status: 200,
      handler: alerts.getById,
      args: ['user-1', ID],
    },
    {
      method: 'patch' as const,
      path: `/alerts/${ID}`,
      body: pause,
      status: 200,
      handler: alerts.update,
      args: ['user-1', 'PRO', ID, pause],
    },
    {
      method: 'delete' as const,
      path: `/alerts/${ID}`,
      status: 200,
      handler: alerts.remove,
      args: ['user-1', ID],
    },
    {
      method: 'post' as const,
      path: '/alerts/line',
      body: newLineAlert,
      status: 201,
      handler: lineAlerts.attach,
      args: ['user-1', 'PRO', expect.objectContaining(newLineAlert)],
    },
    {
      method: 'patch' as const,
      path: `/alerts/line/${ID}`,
      body: pause,
      status: 200,
      handler: lineAlerts.update,
      args: ['user-1', 'PRO', ID, pause],
    },
    {
      method: 'delete' as const,
      path: `/alerts/line/${ID}`,
      status: 200,
      handler: lineAlerts.remove,
      args: ['user-1', ID],
    },
  ])(
    '$method $path reaches its own handler',
    async ({ method, path, body, status, handler, args }) => {
      const res = await request(app.getHttpServer())[method](path).send(body);

      expect(res.status).toBe(status);
      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith(...args);
    }
  );
});
