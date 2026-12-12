/**
 * E-mails the operator when a country's trailing-12-month sales near its
 * VAT/GST registration threshold (60, 80, 95 and 100 percent), or on the
 * first sale where there is no threshold. Each level is said once per country;
 * the record resets when sales fall back under 60 percent.
 *
 * It only warns. Registering, and then collecting the tax, stay the
 * operator's decisions.
 *
 * Server only.
 *
 * @module lib/admin/analytics/threshold-alerts
 */

import { prisma } from '@/lib/db/prisma';
import { sendEmail } from '@/lib/email/email';
import { logger } from '@/lib/logger';

import {
  JURISDICTIONS,
  classifyAlertLevel,
  type AlertLevel,
} from './jurisdictions';
import {
  FX_SAFETY_MARGIN,
  getThresholdSalesByIso,
  type JurisdictionSales,
} from './threshold-sales';

const STATE_KEY = 'tax_threshold_alert_state';

/** Levels worth a message, lowest first. */
const RANK: Partial<Record<AlertLevel, number>> = {
  LEVEL_1_WARN: 1,
  LEVEL_2_ACTION: 2,
  LEVEL_3_CRITICAL: 3,
  ACTIVE_COLLECTING: 4,
};

const ADVICE: Partial<Record<AlertLevel, string>> = {
  LEVEL_1_WARN: 'Past 60%. Plan the registration with your accountant.',
  LEVEL_2_ACTION: 'Past 80%. Start the registration now.',
  LEVEL_3_CRITICAL: 'Past 95%. Register before taking more sales there.',
  ACTIVE_COLLECTING:
    'Registration is due: the threshold is passed, or there is none.',
};

/** What must be done in a country besides registering, said in the mail. */
const BEFORE_REGISTERING: Record<string, string> = {
  TH: 'Bank-transfer (PromptPay) orders cannot add VAT yet: have that built before you register.',
};

export interface ThresholdAlert {
  iso: string;
  name: string;
  level: AlertLevel;
  salesUsd: number;
  utilizationPct: number;
  approxLocalSales: number;
  rate: number;
  rateSource: JurisdictionSales['rateSource'];
  /** null where tax is due from the first sale. */
  threshold: number | null;
  currency: string;
}

export type AlertedLevels = Record<string, AlertLevel>;

export function planThresholdAlerts(
  salesByIso: Map<string, JurisdictionSales>,
  alerted: AlertedLevels
): { alerts: ThresholdAlert[]; next: AlertedLevels } {
  const alerts: ThresholdAlert[] = [];
  const next: AlertedLevels = {};

  for (const jurisdiction of JURISDICTIONS) {
    const { iso } = jurisdiction;
    const sales = salesByIso.get(iso);
    const salesUsd = sales?.usd ?? 0;
    // A place with no threshold reads as "collecting" even before any sale.
    if (!sales || salesUsd <= 0) continue;

    const { level, utilizationPct, approxLocalSales } = classifyAlertLevel(
      jurisdiction,
      salesUsd,
      sales.local
    );
    const rank = RANK[level] ?? 0;
    if (rank === 0) continue;

    const before = alerted[iso];
    if (before && (RANK[before] ?? 0) >= rank) {
      next[iso] = before;
      continue;
    }
    next[iso] = level;
    alerts.push({
      iso,
      name: jurisdiction.name,
      level,
      salesUsd,
      rate: sales.rate,
      rateSource: sales.rateSource,
      utilizationPct: utilizationPct ?? 0,
      approxLocalSales: approxLocalSales ?? 0,
      threshold: jurisdiction.thresholdLocalAmount,
      currency: jurisdiction.thresholdCurrency,
    });
  }

  return { alerts, next };
}

const amount = (value: number): string =>
  Math.round(value).toLocaleString('en-US');

/** How a dollar sale was turned into the threshold's currency. */
function conversionNote(a: ThresholdAlert): string {
  if (a.threshold === null || a.currency === 'USD') return '';
  const kind = a.rateSource === 'live' ? 'live rate' : 'fixed rate';
  return ` Converted at 1 USD = ${a.rate} ${a.currency}, ${kind}, plus ${FX_SAFETY_MARGIN * 100}%.`;
}

function buildMail(
  alerts: ThresholdAlert[],
  env: Record<string, string | undefined>
): { subject: string; html: string } {
  const base = (env['NEXT_PUBLIC_APP_URL'] ?? '').trim().replace(/\/+$/, '');
  const rows = alerts
    .map((a) => {
      const position =
        a.threshold === null
          ? `USD ${amount(a.salesUsd)} sold, no threshold`
          : `${a.currency} ${amount(a.approxLocalSales)} of ${amount(a.threshold)} (${Math.floor(a.utilizationPct)}%)`;
      const also = BEFORE_REGISTERING[a.iso];
      return `<li><strong>${a.name}</strong>: ${position}. ${ADVICE[a.level] ?? ''}${conversionNote(a)}${also ? ` ${also}` : ''}</li>`;
    })
    .join('');

  return {
    subject: `VAT threshold alert: ${alerts.map((a) => a.name).join(', ')}`,
    html:
      `<p>Sales in the last 12 months:</p><ul>${rows}</ul>` +
      `<p>Sales received in a country's own currency are counted as received; ` +
      `dollar sales are converted with a margin, so a warning comes early. ` +
      `The United States figure is a country total; its thresholds apply per state. ` +
      `Confirm with your accountant.</p>` +
      `<p><a href="${base}/admin/business-intelligence/regional">Open the regional dashboard</a></p>`,
  };
}

function readState(value: string | undefined): AlertedLevels {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object'
      ? (parsed as AlertedLevels)
      : {};
  } catch {
    return {};
  }
}

export type ThresholdAlertResult =
  | { status: 'NOT_CONFIGURED' | 'NOTHING_NEW' | 'SEND_FAILED' }
  | { status: 'SENT'; countries: string[] };

export async function runThresholdAlert(
  env: Record<string, string | undefined> = process.env
): Promise<ThresholdAlertResult> {
  const to = env['ADMIN_NOTIFY_EMAIL']?.trim();
  if (!to) return { status: 'NOT_CONFIGURED' };

  const [salesByIso, row] = await Promise.all([
    getThresholdSalesByIso(),
    prisma.systemConfig.findUnique({
      where: { key: STATE_KEY },
      select: { value: true },
    }),
  ]);
  const { alerts, next } = planThresholdAlerts(
    salesByIso,
    readState(row?.value)
  );

  if (alerts.length > 0) {
    const mail = buildMail(alerts, env);
    const sent = await sendEmail(to, mail.subject, mail.html);
    if (!sent.success) {
      logger.warn('VAT threshold alert was not accepted');
      return { status: 'SEND_FAILED' };
    }
  }

  // Saved after the mail, so a failed one is tried again the next day.
  const value = JSON.stringify(next);
  if (value !== (row?.value ?? '{}')) {
    await prisma.systemConfig.upsert({
      where: { key: STATE_KEY },
      update: { value },
      create: {
        key: STATE_KEY,
        value,
        valueType: 'json',
        description: 'Highest VAT threshold level already mailed per country',
        category: 'tax',
      },
    });
  }

  return alerts.length > 0
    ? { status: 'SENT', countries: alerts.map((a) => a.iso) }
    : { status: 'NOTHING_NEW' };
}
