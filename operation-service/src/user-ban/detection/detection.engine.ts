/**
 * What one signal of the `ub:sig` stream becomes (design v1.2 §8.1, §8.4, order UB-6a): a stored
 * `SecuritySignal` row with keyed hashes of its identifiers, and the account's decayed score at
 * that moment. Nothing is enforced and no case is made: the verdict is kept with the row.
 *
 * A thrown error means the signal was not dealt with and may be tried again.
 */

import { Injectable, Logger } from '@nestjs/common';
import {
  UB_KILL_KEY,
  UB_SEVERITIES,
  effectiveUbMode,
  getUbRule,
  identityValue,
  modeRunsDetection,
  parseUbSignalEnvelope,
  resolveUbConfig,
  type UbMode,
  type UbSeverity,
  type UbSignalEnvelope,
  type UbSignalOutcome,
} from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

import {
  ROUTE_RULE,
  fieldsKey,
  objectsKey,
  repeatsKey,
  routesKey,
  scoreKey,
  triesKey,
  valuesKey,
} from './detection-keys';
import {
  FIELD_WINDOW_MS,
  OBJECT_WINDOW_MS,
  REPEAT_WINDOW_MS,
  ROUTE_WINDOW_MS,
  SCORE_WINDOW_MS,
  VALUE_WINDOW_MS,
  attemptSeverity,
  attemptWindowMs,
  computeScore,
  countsAttempts,
  countsFields,
  countsObjects,
  countsRepeats,
  countsValues,
  fieldSeverity,
  objectSeverity,
  repeatSeverity,
  routeSeverity,
  severityPoints,
  valueSeverity,
  verdictOf,
  type ScoreEvent,
} from './score';

const DAY_MS = 86_400_000;
/** Settings are read at most this often (design §8.7). */
const SETTINGS_TTL_MS = 10_000;

/** `counted`: noted, with no record of its own. */
export type ProcessResult = 'stored' | 'counted' | 'duplicate' | 'ignored';

/** Where an account stands on a rule that records nothing below a threshold. */
interface Tries {
  /** Tries, or how many different things, in the window. */
  attempts: number;
  severity: UbSeverity;
  windowMs: number;
  /** For different things: the kind they are counted in. */
  kind?: string;
}

interface RuleSettings {
  mode: UbMode;
  enabled: boolean;
  points: number;
  watch: number;
  ban: number;
  familyMin: number;
  halfLifeHours: number;
  retentionDays: number;
}

interface Scored {
  severity: UbSeverity;
  points: number;
  outcome: UbSignalOutcome;
}

@Injectable()
export class DetectionEngine {
  private readonly logger = new Logger(DetectionEngine.name);
  private readonly cache = new Map<
    string,
    { until: number; settings: RuleSettings }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  async process(raw: string): Promise<ProcessResult> {
    const envelope = this.parse(raw);
    if (!envelope) return 'ignored';

    const settings = await this.settings(envelope.ruleId);
    if (!modeRunsDetection(settings.mode) || !settings.enabled) {
      return 'ignored';
    }
    if ((await this.redis.getClient().exists(UB_KILL_KEY)) > 0) {
      return 'ignored';
    }
    let tries: Tries | undefined;
    if (countsAttempts(envelope.ruleId) || countsObjects(envelope.ruleId)) {
      const reached = await this.countTry(envelope);
      if (!reached) return 'counted';
      tries = reached;
    }
    const stored = await this.prisma.securitySignal.findUnique({
      where: { id: envelope.id },
      select: { id: true },
    });
    if (stored) return 'duplicate';
    if (tries && (await this.isRecorded(envelope, tries))) {
      return 'counted';
    }

    // Before the score: without a key ring nothing can be stored.
    const identifiers = this.hashes(envelope);
    const scored = await this.score(envelope, settings, tries);
    return this.store(envelope, identifiers, scored, settings);
  }

  private parse(raw: string): UbSignalEnvelope | null {
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      input = undefined;
    }
    const parsed = parseUbSignalEnvelope(input);
    if (parsed.success) return parsed.data;
    this.logger.warn('an entry of the stream is not a valid signal');
    return null;
  }

  private async settings(
    ruleId: UbSignalEnvelope['ruleId']
  ): Promise<RuleSettings> {
    const cached = this.cache.get(ruleId);
    if (cached && cached.until > Date.now()) return cached.settings;

    const family = getUbRule(ruleId).family;
    const keys = {
      mode: 'user_ban.mode',
      familyMode: `user_ban.mode.family.${family}`,
      enabled: `user_ban.rule.${ruleId}.enabled`,
      points: `user_ban.rule.${ruleId}.points`,
      watch: 'user_ban.thresholds.watch',
      ban: 'user_ban.thresholds.ban',
      familyMin: 'user_ban.family_diversity_min',
      halfLifeHours: 'user_ban.half_life_hours',
      retentionDays: 'user_ban.retention.signals_no_case_days',
    };
    const rows = await this.prisma.systemConfig.findMany({
      where: { key: { in: Object.values(keys) } },
      select: { key: true, value: true },
    });
    const byKey = new Map(rows.map((row) => [row.key, row.value]));
    const read = <T>(key: string): T =>
      resolveUbConfig(key, byKey.get(key)).value as T;

    const settings: RuleSettings = {
      mode: effectiveUbMode(
        read<UbMode>(keys.mode),
        read<UbMode | 'inherit'>(keys.familyMode)
      ),
      enabled: read<boolean>(keys.enabled),
      points: read<number>(keys.points),
      watch: read<number>(keys.watch),
      ban: read<number>(keys.ban),
      familyMin: read<number>(keys.familyMin),
      halfLifeHours: read<number>(keys.halfLifeHours),
      retentionDays: read<number>(keys.retentionDays),
    };
    this.cache.set(ruleId, {
      until: Date.now() + SETTINGS_TTL_MS,
      settings,
    });
    return settings;
  }

  private hashes(envelope: UbSignalEnvelope): {
    kid: string;
    ipHash: string;
    didHash: string | null;
    fpHash: string | null;
  } {
    const keyring = parseKeyring(process.env);
    const hash = (kind: 'ip' | 'did' | 'fp', value: string): string =>
      keyring.hmacIdentifier(identityValue(kind, value)).hash;
    const { ip } = envelope.net;
    const did = envelope.device?.did;
    const fp = envelope.device?.fp;
    return {
      kid: keyring.activeKid,
      // The column is not nullable: empty means no address.
      ipHash: ip ? hash('ip', ip) : '',
      didHash: did ? hash('did', did) : null,
      fpHash: fp ? hash('fp', fp) : null,
    };
  }

  /**
   * Counts one try of a rule that counts them, or one different thing; null when there is nothing
   * to record.
   */
  private async countTry(envelope: UbSignalEnvelope): Promise<Tries | null> {
    const { ruleId, userId } = envelope;
    if (!envelope.attributable || userId === null) return null;
    const at = Date.parse(envelope.ts);
    if (countsObjects(ruleId)) {
      return this.countObject(envelope, userId, at);
    }
    const windowMs = attemptWindowMs(ruleId);
    const attempts = await this.countDistinct(
      triesKey(ruleId, userId),
      envelope.id,
      at,
      windowMs
    );
    const severity = attemptSeverity(ruleId, attempts);
    return severity && { attempts, severity, windowMs };
  }

  /** Different things of one kind: the emitter names the kind and a digest of each. */
  private async countObject(
    envelope: UbSignalEnvelope,
    userId: string,
    at: number
  ): Promise<Tries | null> {
    const { field: kind, valueSha256: digest } = envelope.evidence ?? {};
    if (!kind || !digest) return null;
    const attempts = await this.countDistinct(
      objectsKey(kind, userId),
      digest,
      at,
      OBJECT_WINDOW_MS
    );
    const severity = objectSeverity(envelope.ruleId, attempts);
    return severity && { attempts, severity, windowMs: OBJECT_WINDOW_MS, kind };
  }

  /** Whether this step of the rule, and kind, is already on record for the account. */
  private async isRecorded(
    envelope: UbSignalEnvelope,
    { severity, windowMs, kind }: Tries
  ): Promise<boolean> {
    const found = await this.prisma.securitySignal.findFirst({
      where: {
        userId: envelope.userId,
        ruleId: envelope.ruleId,
        severity: { in: UB_SEVERITIES.slice(UB_SEVERITIES.indexOf(severity)) },
        createdAt: {
          gt: new Date(Date.parse(envelope.ts) - windowMs),
        },
        ...(kind && { evidence: { path: ['field'], equals: kind } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /** Adds the signal to the account's history and reads where the score stands now. */
  private async score(
    envelope: UbSignalEnvelope,
    settings: RuleSettings,
    tries: Tries | undefined
  ): Promise<Scored> {
    const rule = getUbRule(envelope.ruleId);
    const { userId } = envelope;
    // A signal charged to nobody never scores anybody.
    if (!envelope.attributable || userId === null) {
      return {
        severity: rule.severity,
        points: 0,
        outcome: { verdict: 'none', score: 0 },
      };
    }

    const at = Date.parse(envelope.ts);
    let severity: UbSeverity = rule.severity;
    let distinctRoutes: number | undefined;
    let distinctValues: number | undefined;
    let distinctFields: number | undefined;
    let attempts = tries?.attempts;
    const value = envelope.evidence?.valueSha256;
    const field = envelope.evidence?.field;
    if (tries) {
      severity = tries.severity;
    } else if (countsRepeats(envelope.ruleId)) {
      const signals = await this.countDistinct(
        repeatsKey(envelope.ruleId, userId),
        envelope.id,
        at,
        REPEAT_WINDOW_MS
      );
      const raised = repeatSeverity(envelope.ruleId, signals);
      if (raised) {
        severity = raised;
        attempts = signals;
      }
    } else if (envelope.ruleId === ROUTE_RULE) {
      distinctRoutes = await this.countDistinct(
        routesKey(userId),
        envelope.ctx.route,
        at,
        ROUTE_WINDOW_MS
      );
      severity = routeSeverity(distinctRoutes);
    } else if (value && countsValues(envelope.ruleId)) {
      distinctValues = await this.countDistinct(
        valuesKey(envelope.ruleId, userId),
        value,
        at,
        VALUE_WINDOW_MS
      );
      severity = valueSeverity(envelope.ruleId, distinctValues, rule.severity);
    } else if (value && field && countsFields(envelope.ruleId)) {
      distinctFields = await this.countDistinct(
        fieldsKey(envelope.ruleId, userId, value),
        field.replace(/\[\d+\]/g, ''),
        at,
        FIELD_WINDOW_MS
      );
      severity = fieldSeverity(envelope.ruleId, distinctFields, rule.severity);
    }
    const points = rule.scored
      ? severityPoints(severity, rule.severity, settings.points)
      : 0;

    const events = await this.addEvent(userId, {
      id: envelope.id,
      ruleId: envelope.ruleId,
      points,
      at,
    });
    const result = computeScore(events, at, settings.halfLifeHours);
    const score = Math.round(result.score);

    return {
      severity,
      points: result.awarded.get(envelope.id) ?? 0,
      outcome: {
        verdict: verdictOf(
          { severity, score, families: result.families },
          settings
        ),
        score,
        ...(distinctRoutes !== undefined && { distinctRoutes }),
        ...(distinctValues !== undefined && { distinctValues }),
        ...(distinctFields !== undefined && { distinctFields }),
        ...(attempts !== undefined && { attempts }),
      },
    };
  }

  /** Notes `member` under the key and counts the different ones of the window. */
  private async countDistinct(
    key: string,
    member: string,
    at: number,
    windowMs: number
  ): Promise<number> {
    const replies = await this.redis
      .getClient()
      .multi()
      .zadd(key, 'GT', at, member)
      .zremrangebyscore(key, '-inf', `(${at - windowMs}`)
      .zcount(key, at - windowMs, '+inf')
      .pexpire(key, windowMs)
      .exec();
    return Number(reply(replies, 2));
  }

  private async addEvent(
    userId: string,
    event: ScoreEvent
  ): Promise<ScoreEvent[]> {
    const key = scoreKey(userId);
    const replies = await this.redis
      .getClient()
      .multi()
      .zadd(key, event.at, `${event.ruleId}|${event.points}|${event.id}`)
      .zremrangebyscore(key, '-inf', `(${event.at - SCORE_WINDOW_MS}`)
      .zrange(key, 0, -1, 'WITHSCORES')
      .pexpire(key, SCORE_WINDOW_MS)
      .exec();
    const flat = reply(replies, 2) as string[];
    const events: ScoreEvent[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const [ruleId, points, id] = flat[i]!.split('|');
      events.push({
        id: id!,
        ruleId: ruleId as ScoreEvent['ruleId'],
        points: Number(points),
        at: Number(flat[i + 1]),
      });
    }
    return events;
  }

  private async store(
    envelope: UbSignalEnvelope,
    identifiers: ReturnType<DetectionEngine['hashes']>,
    scored: Scored,
    settings: RuleSettings
  ): Promise<ProcessResult> {
    const createdAt = new Date(envelope.ts);
    const { ctx, net, device } = envelope;
    try {
      await this.prisma.securitySignal.create({
        data: {
          id: envelope.id,
          createdAt,
          userId: envelope.attributable ? envelope.userId : null,
          ruleId: envelope.ruleId,
          severity: scored.severity,
          points: scored.points,
          // Nothing is enforced yet, whatever the stored mode says.
          mode: 'shadow',
          attributable: envelope.attributable,
          src: envelope.src,
          method: ctx.method,
          route: ctx.route,
          status: ctx.status ?? null,
          requestId: ctx.requestId ?? null,
          ip: net.ip,
          ...identifiers,
          os: device?.os ?? null,
          browser: device?.browser ?? null,
          country: net.country ?? null,
          asn: net.asn ?? null,
          evidence: { ...envelope.evidence, ...scored.outcome },
          retainUntil: new Date(
            createdAt.getTime() + settings.retentionDays * DAY_MS
          ),
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return 'duplicate';
      throw error;
    }
    return 'stored';
  }
}

/** The answer of one command of a `MULTI`; its error fails the signal. */
function reply(
  replies: Array<[Error | null, unknown]> | null,
  index: number
): unknown {
  const entry = replies?.[index];
  if (!entry) throw new Error('redis gave no answer');
  if (entry[0]) throw entry[0];
  return entry[1];
}
