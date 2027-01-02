/**
 * The public list of countries that take local payment (design rev 5.3, section 3.3 step 1): the
 * currency, the domestic rails, the confirmation time and a badge. No agent is named or counted.
 *
 * Badge: `AVAILABLE` when an agent who is online, unpaused, within their hours, with an open account
 * and float for one sale can take an order now; `LIMITED_HOURS` when only agents who accept orders
 * out of hours can; `PAUSED` otherwise (also while no price or fee is set).
 *
 * @module lib/remittance/countries
 */

import 'server-only';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { getRemittanceSettings } from './config';
import { isWithinOperatingHours } from './hours';

export type CountryAvailability = 'AVAILABLE' | 'LIMITED_HOURS' | 'PAUSED';

export interface RemittanceCountryListing {
  countryCode: string;
  currencyCode: string;
  rails: string[];
  confirmationSlaSeconds: number;
  availability: CountryAvailability;
  /** Thailand only: how a Thai customer pays. */
  thailandRoutingMode?: string;
}

export interface RemittanceCountryList {
  programEnabled: boolean;
  countries: RemittanceCountryListing[];
}

export async function listRemittanceCountries(
  now: Date = new Date()
): Promise<RemittanceCountryList> {
  const settings = await getRemittanceSettings();
  if (settings.programEnabled.value !== true) {
    return { programEnabled: false, countries: [] };
  }
  const countries = await prisma.remittanceCountryConfig.findMany({
    where: { enabled: true },
    orderBy: { countryCode: 'asc' },
    select: {
      countryCode: true,
      currencyCode: true,
      thailandRoutingMode: true,
      slaOperatingSeconds: true,
      agentFeePctOverride: true,
    },
  });
  const agents = await prisma.remittanceAgent.findMany({
    where: {
      countryCode: { in: countries.map((country) => country.countryCode) },
      status: 'ACTIVE',
    },
    select: {
      countryCode: true,
      isOnline: true,
      slaPaused: true,
      adminPaused: true,
      acceptsOffHours: true,
      timezone: true,
      operatingHoursJson: true,
      holidaysJson: true,
      wallet: { select: { availableFloatUsdt: true } },
      railAccounts: {
        where: { status: 'ACTIVE' },
        select: { countryCode: true, railCode: true },
      },
    },
  });

  const price = settings.monthlyRetailPriceUsd.value;
  const listings = countries.map((country) => {
    const fee =
      country.agentFeePctOverride?.toString() ?? settings.feePct.value;
    // What one sale takes from an agent's float.
    const debit =
      price === null || fee === null
        ? null
        : new Prisma.Decimal(price)
            .times(new Prisma.Decimal(100).minus(fee))
            .dividedBy(100);

    const local = agents.filter((a) => a.countryCode === country.countryCode);
    const rails = new Set<string>();
    let availability: CountryAvailability = 'PAUSED';
    for (const agent of local) {
      const own = agent.railAccounts.filter(
        (account) => account.countryCode === country.countryCode
      );
      own.forEach((account) => rails.add(account.railCode));
      const canTake =
        debit !== null &&
        agent.isOnline &&
        !agent.slaPaused &&
        !agent.adminPaused &&
        own.length > 0 &&
        agent.wallet !== null &&
        new Prisma.Decimal(agent.wallet.availableFloatUsdt).gte(debit);
      if (!canTake) continue;
      if (
        isWithinOperatingHours(
          agent.operatingHoursJson,
          agent.holidaysJson,
          agent.timezone,
          now
        )
      ) {
        availability = 'AVAILABLE';
      } else if (agent.acceptsOffHours && availability === 'PAUSED') {
        availability = 'LIMITED_HOURS';
      }
    }

    return {
      countryCode: country.countryCode,
      currencyCode: country.currencyCode,
      rails: [...rails].sort(),
      confirmationSlaSeconds: country.slaOperatingSeconds,
      availability,
      ...(country.countryCode === 'TH'
        ? {
            thailandRoutingMode: country.thailandRoutingMode ?? 'DIRECT_ONLY',
          }
        : {}),
    };
  });

  return { programEnabled: true, countries: listings };
}
