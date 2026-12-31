/**
 * Reads the `ub:sig` stream in a consumer group and hands each entry to the engine (design v1.2
 * §8.1). An entry is acknowledged once it was dealt with, and removed from the stream, which
 * holds raw identifiers. A failed one stays pending and is claimed again after a minute; after a
 * few tries it is dropped, so one bad entry cannot stay for ever.
 *
 * Not started on its own: `start()` is called only by main-worker.ts, as for the alert worker. It
 * reads nothing without a usable key ring, because nothing could be stored.
 */

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  UB_SIGNAL_FIELD,
  UB_SIGNAL_GROUP,
  UB_SIGNAL_STREAM,
} from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';
import type Redis from 'ioredis';

import { RedisService } from '../../redis/redis.service';

import { DetectionEngine } from './detection.engine';

const CONSUMER = 'engine';
const BATCH = 50;
const BLOCK_MS = 5_000;
/** How long a failed entry rests before it is claimed again. */
const RETRY_AFTER_MS = 60_000;
const MAX_ATTEMPTS = 5;
/** The pause after a failed round, so an outage does not spin. */
const PAUSE_MS = 5_000;
/** The longest a shutdown waits for the round in hand. */
const STOP_WAIT_MS = 2_000;

type Entry = [id: string, fields: string[] | null];

@Injectable()
export class DetectionConsumer implements OnModuleDestroy {
  private readonly logger = new Logger(DetectionConsumer.name);
  private connection: Redis | null = null;
  private running = false;
  private loop: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  private readonly failures = new Map<string, number>();

  constructor(
    private readonly redis: RedisService,
    private readonly engine: DetectionEngine
  ) {}

  /** Returns at once: the reading goes on in the background. */
  start(): void {
    if (this.running) return;
    try {
      parseKeyring(process.env);
    } catch (error) {
      // The key ring's messages are fixed text.
      this.logger.error(
        `signals are not read: ${(error as Error).message}. They stay in the stream.`
      );
      return;
    }
    // A blocking read holds its connection, so it has its own, with no limit on retries.
    this.connection = this.redis
      .getClient()
      .duplicate({ maxRetriesPerRequest: null });
    this.connection.on('error', (error: Error) => {
      this.logger.warn(`the signal stream connection failed: ${error.name}`);
    });
    this.running = true;
    this.loop = this.read(this.connection);
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    // Ends a blocking read at once.
    this.connection?.disconnect();
    this.wake?.();
    // A signal that hangs does not hold up the shutdown: it is claimed again later.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      this.loop,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, STOP_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
  }

  async ensureGroup(connection: Redis): Promise<void> {
    try {
      await connection.xgroup(
        'CREATE',
        UB_SIGNAL_STREAM,
        UB_SIGNAL_GROUP,
        '0',
        'MKSTREAM'
      );
    } catch (error) {
      if (!String((error as Error).message).startsWith('BUSYGROUP')) {
        throw error;
      }
    }
  }

  /** One round: the entries due again, then the new ones. Returns how many were handled. */
  async drain(connection: Redis): Promise<number> {
    const claimed = (await connection.xautoclaim(
      UB_SIGNAL_STREAM,
      UB_SIGNAL_GROUP,
      CONSUMER,
      RETRY_AFTER_MS,
      '0-0',
      'COUNT',
      BATCH
    )) as [string, Entry[]];
    let handled = await this.handle(connection, claimed[1]);

    const fresh = (await connection.xreadgroup(
      'GROUP',
      UB_SIGNAL_GROUP,
      CONSUMER,
      'COUNT',
      BATCH,
      'BLOCK',
      BLOCK_MS,
      'STREAMS',
      UB_SIGNAL_STREAM,
      '>'
    )) as Array<[string, Entry[]]> | null;
    for (const [, entries] of fresh ?? []) {
      handled += await this.handle(connection, entries);
    }
    return handled;
  }

  private async handle(connection: Redis, entries: Entry[]): Promise<number> {
    for (const [id, fields] of entries) {
      const at = fields?.indexOf(UB_SIGNAL_FIELD) ?? -1;
      const raw = at >= 0 ? (fields![at + 1] ?? '') : '';
      try {
        await this.engine.process(raw);
      } catch (error) {
        const tries = (this.failures.get(id) ?? 0) + 1;
        // The kind only: a database error's message can quote the values of a query.
        const kind = error instanceof Error ? error.name : 'unknown';
        if (tries < MAX_ATTEMPTS) {
          this.failures.set(id, tries);
          this.logger.warn(`a signal failed (${kind}), it will be tried again`);
          continue;
        }
        this.logger.error(`a signal is dropped after ${tries} tries (${kind})`);
      }
      this.failures.delete(id);
      await connection.xack(UB_SIGNAL_STREAM, UB_SIGNAL_GROUP, id);
      await connection.xdel(UB_SIGNAL_STREAM, id);
    }
    return entries.length;
  }

  private async read(connection: Redis): Promise<void> {
    let grouped = false;
    while (this.running) {
      try {
        if (!grouped) {
          await this.ensureGroup(connection);
          grouped = true;
        }
        // An empty round without a blocking server would otherwise spin.
        if ((await this.drain(connection)) === 0) await this.pause(0);
      } catch (error) {
        if (!this.running) return;
        // The group is gone if the stream was removed.
        grouped = false;
        this.logger.warn(
          `the signal stream is not read: ${(error as Error).name}`
        );
        await this.pause(PAUSE_MS);
      }
    }
  }

  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
      this.wake = done;
    });
  }
}
