/**
 * The AI pre-screen worker (View Bonus v2 M2, ADR-102). It runs after the claim commit
 * (`after()`), from the recovery cron, and on the admin's Retry:
 *
 *  1. takes a QUEUED review atomically (attempts + 1);
 *  2. reads the recording from the evidence store and asks the model;
 *  3. validates the answer and applies the deterministic rules of `ai-video-triage.ts`;
 *  4. writes the lane. A failure goes back to QUEUED; after `AI_REVIEW_MAX_ATTEMPTS` it is FAILED in
 *     the AMBER lane, so an AI outage never blocks a payout (a person reviews the claim).
 *
 * It writes ONLY `ResellerBonusAiReview`: never the claim, never money. Logs carry ids and short
 * codes, never model output. Server only.
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AiReviewError, type VideoReviewModel } from './ai-video-model';
import {
  VIDEO_ANALYSIS_JSON_SCHEMA,
  VIDEO_REVIEW_SYSTEM_INSTRUCTION,
  buildVideoReviewPrompt,
  triageReview,
  videoAnalysisSchema,
} from './ai-video-triage';
import { usdStringToCents } from './bonus-math';
import { loadEvidenceForReview } from './bonus-ops';
import { stringList } from './bonus-terms';
import {
  AI_REVIEW_MAX_ATTEMPTS,
  AI_REVIEW_STALE_AFTER_MS,
  MAX_EVIDENCE_VIDEO_BYTES,
} from './evidence-config';
import { isAiVideoReviewEnabled } from './evidence-gates';
import { createGeminiVideoModel } from './gemini-video-adapter';
import { streamEvidence } from './storage';

export interface AiReviewDeps {
  model?: VideoReviewModel;
  now?: () => Date;
  random?: () => number;
}

export type AiReviewOutcome = 'done' | 'skipped' | 'retry' | 'failed';

async function readRecording(key: string): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of await streamEvidence(key)) {
    total += chunk.byteLength;
    if (total > MAX_EVIDENCE_VIDEO_BYTES) {
      throw new AiReviewError('EVIDENCE_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const centsOf = (value: { toString(): string } | null): number =>
  value === null ? 0 : (usdStringToCents(value.toString()) ?? 0);

/** The reseller's View Bonus approved or paid since the 1st of this month (UTC), in cents. */
async function monthlyBonusCents(
  resellerId: string,
  claimId: string,
  now: Date
): Promise<number> {
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const rows = await prisma.resellerViewBonusClaim.findMany({
    where: {
      resellerId,
      id: { not: claimId },
      status: { in: ['APPROVED', 'PAID'] },
      reviewedAt: { gte: monthStart },
    },
    select: { calculatedBonusUsd: true },
    take: 500,
  });
  return rows.reduce((sum, r) => sum + centsOf(r.calculatedBonusUsd), 0);
}

async function analyzeClaim(claimId: string, deps: AiReviewDeps, now: Date) {
  const claim = await prisma.resellerViewBonusClaim.findUnique({
    where: { id: claimId },
    select: {
      resellerId: true,
      bonusGeoMode: true,
      ratePer1kUsd: true,
      capUsd: true,
      createdAt: true,
      videoSubmission: {
        select: {
          platform: true,
          title: true,
          captionText: true,
          publishedUrl: true,
          publishedAt: true,
        },
      },
      contract: {
        select: { eligibleCountries: true, minGeoSharePct: true },
      },
    },
  });
  const evidence = await loadEvidenceForReview(claimId);
  if (!claim || !evidence) throw new AiReviewError('EVIDENCE_MISSING');

  const model = deps.model ?? createGeminiVideoModel();
  const response = await model.analyze({
    bytes: await readRecording(evidence.key),
    mimeType: evidence.mime,
    systemInstruction: VIDEO_REVIEW_SYSTEM_INSTRUCTION,
    prompt: buildVideoReviewPrompt(claim.videoSubmission),
    jsonSchema: VIDEO_ANALYSIS_JSON_SCHEMA,
  });

  let raw: unknown;
  try {
    raw = JSON.parse(response.text);
  } catch {
    throw new AiReviewError('BAD_MODEL_OUTPUT');
  }
  const parsed = videoAnalysisSchema.safeParse(raw);
  if (!parsed.success) throw new AiReviewError('BAD_MODEL_OUTPUT');

  const verdict = triageReview(parsed.data, {
    platform: claim.videoSubmission.platform,
    bonusGeoMode: claim.bonusGeoMode,
    eligibleCountries: stringList(claim.contract.eligibleCountries),
    minGeoSharePct: Number(claim.contract.minGeoSharePct.toString()),
    publishedAt: claim.videoSubmission.publishedAt,
    uploadedAt: claim.createdAt,
    rateCents: centsOf(claim.ratePer1kUsd),
    capCents: centsOf(claim.capUsd),
    monthlyBonusCents: await monthlyBonusCents(claim.resellerId, claimId, now),
    random: (deps.random ?? Math.random)(),
  });
  return { analysis: parsed.data, verdict, modelName: response.modelName };
}

const errorCodeOf = (error: unknown): string =>
  error instanceof AiReviewError ? error.code : 'PROVIDER_ERROR';

/**
 * Runs the review of one claim. Never throws: a claim without a QUEUED review is `skipped`.
 */
export async function processBonusAiReview(
  claimId: string,
  deps: AiReviewDeps = {}
): Promise<AiReviewOutcome> {
  const clock = deps.now ?? (() => new Date());
  try {
    if (!isAiVideoReviewEnabled()) {
      // no provider: straight to a person, without spending an attempt
      const moved = await prisma.resellerBonusAiReview.updateMany({
        where: { claimId, status: 'QUEUED' },
        data: {
          status: 'FAILED',
          triageLane: 'AMBER',
          errorCode: 'AI_DISABLED',
          completedAt: clock(),
        },
      });
      return moved.count === 1 ? 'failed' : 'skipped';
    }

    const startedAt = clock();
    const taken = await prisma.resellerBonusAiReview.updateMany({
      where: { claimId, status: 'QUEUED' },
      data: {
        status: 'PROCESSING',
        attempts: { increment: 1 },
        startedAt,
        errorCode: null,
      },
    });
    if (taken.count !== 1) return 'skipped';
    const review = await prisma.resellerBonusAiReview.findUnique({
      where: { claimId },
      select: { attempts: true },
    });
    const attempts = review?.attempts ?? AI_REVIEW_MAX_ATTEMPTS;
    // only this run may write its own result: a newer attempt has a higher count
    const mine = { claimId, status: 'PROCESSING', attempts };

    try {
      const { analysis, verdict, modelName } = await analyzeClaim(
        claimId,
        deps,
        clock()
      );
      await prisma.resellerBonusAiReview.updateMany({
        where: mine,
        data: {
          status: 'DONE',
          triageLane: verdict.lane,
          confidence: analysis.confidence.toFixed(3),
          extractedViews: verdict.extractedViews,
          extractedGeoPct:
            verdict.extractedGeoPct === null
              ? null
              : verdict.extractedGeoPct.toFixed(2),
          analysisJson: {
            ...analysis,
            reasons: verdict.reasons,
            auditSampled: verdict.auditSampled,
          },
          modelName,
          errorCode: null,
          completedAt: clock(),
        },
      });
      return 'done';
    } catch (error) {
      const errorCode = errorCodeOf(error);
      const givenUp = attempts >= AI_REVIEW_MAX_ATTEMPTS;
      console.error('[reseller-ai-review] attempt failed', {
        claimId,
        attempts,
        errorCode,
      });
      await prisma.resellerBonusAiReview.updateMany({
        where: mine,
        data: givenUp
          ? {
              status: 'FAILED',
              triageLane: 'AMBER',
              errorCode,
              completedAt: clock(),
            }
          : { status: 'QUEUED', errorCode },
      });
      return givenUp ? 'failed' : 'retry';
    }
  } catch (error) {
    // the database itself failed: the row stays as it is and the recovery cron takes it
    console.error('[reseller-ai-review] could not run a review', {
      claimId,
      kind: error instanceof Error ? error.name : 'unknown',
    });
    return 'skipped';
  }
}

export interface AiReviewRecovery {
  retried: number;
  givenUp: number;
}

/**
 * Reviews left QUEUED or PROCESSING for over ten minutes (a killed function, a lost `after()`).
 * Under the attempt limit they run again; at the limit they go to AMBER. `limit` bounds how many
 * are run in one call, because each run takes a while.
 */
export async function recoverStuckAiReviews(
  options: { limit: number } & AiReviewDeps
): Promise<AiReviewRecovery> {
  const clock = options.now ?? (() => new Date());
  const result: AiReviewRecovery = { retried: 0, givenUp: 0 };
  const stuck = await prisma.resellerBonusAiReview.findMany({
    where: {
      status: { in: ['QUEUED', 'PROCESSING'] },
      updatedAt: {
        lte: new Date(clock().getTime() - AI_REVIEW_STALE_AFTER_MS),
      },
    },
    orderBy: { updatedAt: 'asc' },
    take: options.limit,
    select: { id: true, claimId: true, attempts: true, updatedAt: true },
  });

  for (const row of stuck) {
    // conditional on updatedAt: two recoveries cannot both take the row
    const same = { id: row.id, updatedAt: row.updatedAt };
    if (row.attempts >= AI_REVIEW_MAX_ATTEMPTS) {
      const closed = await prisma.resellerBonusAiReview.updateMany({
        where: same,
        data: {
          status: 'FAILED',
          triageLane: 'AMBER',
          errorCode: 'STUCK',
          completedAt: clock(),
        },
      });
      result.givenUp += closed.count;
      continue;
    }
    const requeued = await prisma.resellerBonusAiReview.updateMany({
      where: same,
      data: { status: 'QUEUED' },
    });
    if (requeued.count !== 1) continue;
    await processBonusAiReview(row.claimId, options);
    result.retried += 1;
  }
  return result;
}
