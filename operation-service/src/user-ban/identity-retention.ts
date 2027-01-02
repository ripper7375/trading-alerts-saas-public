/**
 * The device and sign-up rows past their age (design §13, order UB-7a), deleted for good. The
 * daily job of `detection-retention.scheduler.ts` runs this. What is kept whatever its age: every
 * row tied to a terminated account, and every sign-up event still open.
 *
 * Rows go in batches. Each delete repeats the age test, so a row written again after it was read
 * stays.
 */

import type { PrismaService } from '../prisma/prisma.service';

const BATCH = 1_000;

/** Reads a batch and deletes it until nothing old is left. */
async function inBatches<T>(
  read: () => Promise<T[]>,
  remove: (rows: T[]) => Promise<{ count: number }>
): Promise<number> {
  let total = 0;
  for (;;) {
    const rows = await read();
    if (rows.length === 0) return total;
    const { count } = await remove(rows);
    total += count;
    // A batch that removed nothing would be read again for ever.
    if (rows.length < BATCH || count === 0) return total;
  }
}

/** Links last seen before `before`, except those of a terminated account. */
export async function deleteOldDeviceLinks(
  prisma: PrismaService,
  before: Date
): Promise<number> {
  const terminated = await prisma.user.findMany({
    where: { accountStatus: 'TERMINATED' },
    select: { id: true },
  });
  const old = { lastSeenAt: { lt: before } };
  return inBatches(
    () =>
      prisma.deviceUserLink.findMany({
        where: { ...old, userId: { notIn: terminated.map((user) => user.id) } },
        select: { didHash: true, userId: true },
        take: BATCH,
      }),
    (rows) => prisma.deviceUserLink.deleteMany({ where: { ...old, OR: rows } })
  );
}

/**
 * Records last seen before `before` that no link is left on, so one linked to a terminated account
 * stays. Walked by key: a kept record must not be read again in place of the ones after it.
 */
export async function deleteOldDeviceRecords(
  prisma: PrismaService,
  before: Date
): Promise<number> {
  const old = { lastSeenAt: { lt: before } };
  let total = 0;
  let after = '';
  for (;;) {
    const rows = await prisma.deviceRecord.findMany({
      where: { ...old, didHash: { gt: after } },
      select: { didHash: true },
      orderBy: { didHash: 'asc' },
      take: BATCH,
    });
    if (rows.length === 0) return total;
    const ids = rows.map((row) => row.didHash);
    const links = await prisma.deviceUserLink.findMany({
      where: { didHash: { in: ids } },
      select: { didHash: true },
    });
    const linked = new Set(links.map((link) => link.didHash));
    const unlinked = ids.filter((id) => !linked.has(id));
    if (unlinked.length > 0) {
      const { count } = await prisma.deviceRecord.deleteMany({
        where: { ...old, didHash: { in: unlinked } },
      });
      total += count;
    }
    if (rows.length < BATCH) return total;
    after = ids[ids.length - 1]!;
  }
}

/** Sign-up events made before `before`, except the open ones. */
export async function deleteOldSignupEvents(
  prisma: PrismaService,
  before: Date
): Promise<number> {
  const closed = { createdAt: { lt: before }, status: { not: 'OPEN' } };
  return inBatches(
    () =>
      prisma.signupBlockEvent.findMany({
        where: closed,
        select: { id: true },
        take: BATCH,
      }),
    (rows) =>
      prisma.signupBlockEvent.deleteMany({
        where: { ...closed, id: { in: rows.map((row) => row.id) } },
      })
  );
}
