/**
 * @jest-environment node
 */

/**
 * Approving one transfer order while another order of the SAME customer is being
 * refunded, against a real PostgreSQL: both take the User row first, so neither
 * is aborted by a deadlock.
 *
 * The interleaving is forced, not timed: a third connection holds the pending
 * order so the approval stops in the middle of its transaction, and the refund
 * is started only once the database reports the approval as waiting. A fourth
 * connection does the watching: inside a transaction `pg_stat_activity` is
 * frozen and would never show the refund's backend.
 *
 * Skipped unless SAMPLE_CODE_TEST_DATABASE_URL points at a THROWAWAY database on
 * this machine with every migration applied (`prisma migrate deploy`). Any other
 * host is refused: this test writes.
 */

const TEST_URL = process.env['SAMPLE_CODE_TEST_DATABASE_URL'];
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

if (TEST_URL) {
  if (!LOOPBACK.includes(new URL(TEST_URL).hostname)) {
    throw new Error('SAMPLE_CODE_TEST_DATABASE_URL must be a loopback address');
  }
  process.env['DATABASE_URL'] = TEST_URL;
}

jest.mock('server-only', () => ({}));
// the app always asks for TLS; a throwaway loopback server has none
jest.mock('@/lib/db/postgres-tls', () => ({
  __esModule: true,
  buildPostgresSslOptions: () => false,
}));
jest.mock('@vercel/functions', () => ({
  __esModule: true,
  attachDatabasePool: jest.fn(),
}));

import { randomBytes } from 'crypto';
import { Client } from 'pg';

const describeDb = TEST_URL ? describe : describe.skip;

describeDb('transfer approval and refund on PostgreSQL', () => {
  jest.setTimeout(60_000);

  const run = randomBytes(4).toString('hex');
  const DAY = 86_400_000;

  let db: typeof import('@/lib/db/prisma');
  let review: typeof import('@/lib/transfer/review');

  beforeAll(async () => {
    db = await import('@/lib/db/prisma');
    review = await import('@/lib/transfer/review');
  });

  afterAll(async () => {
    await db?.prisma.$disconnect();
  });

  /** The backend that `pid` is holding up, once there is one. */
  async function blockedBy(client: Client, pid: number): Promise<number> {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const { rows } = await client.query<{ pid: number }>(
        `SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`,
        [pid]
      );
      if (rows[0]) return rows[0].pid;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('nothing ever waited on the expected lock');
  }

  async function newOrder(userId: string, status: string): Promise<string> {
    const order = await db.prisma.transferOrder.create({
      data: {
        reference: `R-${run}-${status}`,
        userId,
        planType: 'FOUR_MONTH',
        priceUsd: 99,
        amountThb: 3500,
        fxRate: 35,
        fxAsOf: new Date(),
        expiresAt: new Date(Date.now() + DAY),
        status,
        payeeNameShown: 'Test Payee',
      },
      select: { id: true },
    });
    return order.id;
  }

  it('both succeed: the refund waits for the approval instead of deadlocking', async () => {
    const { id: userId } = await db.prisma.user.create({
      data: { email: `refund-${run}@example.test`, tier: 'PRO' },
      select: { id: true },
    });
    const paid = await newOrder(userId, 'APPROVED');
    const pending = await newOrder(userId, 'PENDING_REVIEW');
    // What the paid order bought is nearly used up, so a refund run on its own
    // would end PRO: it must see the approval's months.
    await db.prisma.subscription.create({
      data: {
        userId,
        status: 'ACTIVE',
        planType: 'FOUR_MONTH',
        amountUsd: 99,
        billingProvider: 'BANK_TRANSFER',
        expiresAt: new Date(Date.now() + DAY),
      },
    });

    const gate = new Client({ connectionString: TEST_URL });
    const observer = new Client({ connectionString: TEST_URL });
    await gate.connect();
    await observer.connect();
    try {
      await gate.query('BEGIN');
      const gatePid = (
        await gate.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
      ).rows[0]!.pid;
      await gate.query(
        'SELECT 1 FROM "TransferOrder" WHERE "id" = $1 FOR UPDATE',
        [pending]
      );

      const approval = review.approveTransfer({
        orderId: pending,
        adminId: `admin-${run}`,
        bankReference: `BR-${run}`,
        amountReceivedThb: 3500,
        transferredAt: new Date(),
      });
      const approvalPid = await blockedBy(observer, gatePid);
      const refund = review.refundTransfer({
        orderId: paid,
        adminId: `admin-${run}`,
      });
      await blockedBy(observer, approvalPid);
      const settled = Promise.allSettled([approval, refund]);
      await gate.query('COMMIT');

      const [approved, refunded] = await settled;
      expect(approved).toMatchObject({
        status: 'fulfilled',
        value: { ok: true },
      });
      expect(refunded).toMatchObject({
        status: 'fulfilled',
        value: { ok: true, accessEnded: false },
      });
    } finally {
      await gate.end();
      await observer.end();
    }

    const statuses = await db.prisma.transferOrder.findMany({
      where: { userId },
      select: { id: true, status: true },
    });
    expect(Object.fromEntries(statuses.map((o) => [o.id, o.status]))).toEqual({
      [paid]: 'REFUNDED',
      [pending]: 'APPROVED',
    });
    const user = await db.prisma.user.findUnique({
      where: { id: userId },
      select: { tier: true },
    });
    expect(user?.tier).toBe('PRO');
  });
});
