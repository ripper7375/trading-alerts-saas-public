/**
 * The web app recognises this service's refusals about an object by their words
 * (`UB_OBJECT_REFUSALS`). This asks the real services, through the real exception filter, and fails
 * when either side changes without the other.
 */

import type { ArgumentsHost } from '@nestjs/common';
import {
  UB_OBJECT_REFUSALS,
  type UbObjectRefusal,
} from '@trading-alerts/types/user-ban';

import { AlertsService } from '../../alerts/alerts.service';
import { LineAlertsService } from '../../alerts/line-alerts.service';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { DrawingsService } from '../../drawings/drawings.service';
import { NotificationsService } from '../../notifications/notifications.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RedisService } from '../../redis/redis.service';
import { UsersService } from '../../users/users.service';

interface Answer {
  status: number;
  error: unknown;
  message: unknown;
}

/** What the service's filter would send for the error `run` throws. */
async function answerOf(run: () => Promise<unknown>): Promise<Answer> {
  try {
    await run();
  } catch (error) {
    const sent: { status: number; body: Record<string, unknown> } = {
      status: 0,
      body: {},
    };
    const response = {
      getHeader: () => undefined,
      setHeader: () => undefined,
      status(status: number) {
        sent.status = status;
        return response;
      },
      json(body: Record<string, unknown>) {
        sent.body = body;
      },
    };
    new AllExceptionsFilter().catch(error, {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => ({ url: '/x' }),
      }),
    } as unknown as ArgumentsHost);
    return {
      status: sent.status,
      error: sent.body['error'],
      message: sent.body['message'],
    };
  }
  throw new Error('the service did not refuse');
}

const OTHER = 'someone-else';
const row = (value: unknown) => ({
  findUnique: async () => value,
  findFirst: async () => value,
});

const prismaWith = (tables: Record<string, unknown>): PrismaService =>
  tables as unknown as PrismaService;
const redis = {} as RedisService;

const alerts = (value: unknown) =>
  new AlertsService(
    prismaWith({ alert: row(value), user: row({ tier: 'PRO' }) })
  );
const line = (tables: Record<string, unknown>) =>
  new LineAlertsService(prismaWith(tables), redis);
const drawings = (value: unknown) =>
  new DrawingsService(prismaWith({ drawing: row(value) }), redis);
const notifications = (value: unknown) =>
  new NotificationsService(prismaWith({ notification: row(value) }));
const users = () =>
  new UsersService(
    prismaWith({
      userSession: { updateMany: async () => ({ count: 0 }) },
      securityAlert: {
        updateMany: async () => ({ count: 0 }),
        findFirst: async () => null,
      },
    }),
    {} as never,
    redis
  );

const theirs = { userId: OTHER };
const theirDrawing = { drawing: { userId: OTHER } };

/** Every refusal about an object, by the web route that forwards to it. */
const REFUSALS: Record<string, Array<() => Promise<unknown>>> = {
  '/api/alerts/[id]': [
    () => alerts(null).getById('me', 'a'),
    () => alerts(theirs).getById('me', 'a'),
    () => alerts(null).update('me', 'PRO', 'a', {}),
    () => alerts(theirs).update('me', 'PRO', 'a', {}),
    () => alerts(null).remove('me', 'a'),
    () => alerts(theirs).remove('me', 'a'),
  ],
  '/api/alerts/line': [
    () =>
      line({ drawing: row(null) }).attach('me', 'PRO', {
        drawingId: 'd',
      } as never),
    () =>
      line({ drawing: row(theirs) }).attach('me', 'PRO', {
        drawingId: 'd',
      } as never),
  ],
  '/api/alerts/line/[id]': [
    () => line({ drawingAlert: row(null) }).update('me', 'PRO', 'l', {}),
    () =>
      line({ drawingAlert: row(theirDrawing) }).update('me', 'PRO', 'l', {}),
    () => line({ drawingAlert: row(null) }).remove('me', 'l'),
    () => line({ drawingAlert: row(theirDrawing) }).remove('me', 'l'),
  ],
  '/api/drawings/[id]': [
    () => drawings(null).update('me', 'd', {}),
    () => drawings(theirs).update('me', 'd', {}),
    () => drawings(null).remove('me', 'd'),
    () => drawings(theirs).remove('me', 'd'),
  ],
  '/api/notifications/[id]': [
    () => notifications(null).getById('me', 'n'),
    () => notifications(theirs).getById('me', 'n'),
    () => notifications(null).remove('me', 'n'),
    () => notifications(theirs).remove('me', 'n'),
  ],
  '/api/notifications/[id]/read': [
    () => notifications(null).markRead('me', 'n'),
    () => notifications(theirs).markRead('me', 'n'),
  ],
  '/api/user/security-alerts/[id]/read': [
    () => users().markSecurityAlertRead('me', 's'),
  ],
  '/api/user/sessions/[id]': [() => users().revokeSession('s', 'me')],
};

const matches = (answer: Answer, refusal: UbObjectRefusal): boolean =>
  answer.status === refusal.status &&
  (refusal.error === undefined || answer.error === refusal.error) &&
  (refusal.message === undefined || answer.message === refusal.message);

const table: Record<string, readonly UbObjectRefusal[]> = UB_OBJECT_REFUSALS;

describe('refusals about an object (order UB-6c2)', () => {
  it('asks every route of the table that this service answers', () => {
    const elsewhere = ['/api/wise/recipients/[id]/revalidate'];
    expect(Object.keys(REFUSALS).sort()).toEqual(
      Object.keys(table)
        .filter((route) => !elsewhere.includes(route))
        .sort()
    );
  });

  it.each(Object.entries(REFUSALS))(
    '%s: every refusal is one the web app knows, and none is unused',
    async (route, calls) => {
      const answers = await Promise.all(calls.map((call) => answerOf(call)));
      const known = table[route]!;
      for (const answer of answers) {
        expect({
          answer,
          known: known.some((refusal) => matches(answer, refusal)),
        }).toEqual({ answer, known: true });
      }
      for (const refusal of known) {
        expect({
          refusal,
          used: answers.some((answer) => matches(answer, refusal)),
        }).toEqual({ refusal, used: true });
      }
    }
  );

  it('does not take a plan limit for a refusal about the object', async () => {
    const full = {
      drawing: row({
        id: 'd',
        userId: 'me',
        type: 'HLINE',
        anchors: [{ time: 1, price: 2 }],
        style: {},
        symbol: 'XAUUSD',
        timeframe: 'M5',
      }),
      alert: { count: async () => 10_000 },
      systemConfig: row(null),
    };
    const limits = await Promise.all(
      [
        // The service reads the plan from the account, not from the session.
        () =>
          new AlertsService(
            prismaWith({ alert: row(theirs), user: row({ tier: 'FREE' }) })
          ).update('me', 'FREE', 'a', {}),
        () => line(full).attach('me', 'FREE', { drawingId: 'd' } as never),
        () => line(full).update('me', 'FREE', 'l', {}),
      ].map((call) => answerOf(call))
    );
    const everything = Object.values(table).flat();
    for (const limit of limits) {
      expect(limit.status).toBe(403);
      expect(everything.some((refusal) => matches(limit, refusal))).toBe(false);
    }
  });
});
