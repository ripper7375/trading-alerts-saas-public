/**
 * The PRO terms the server read for this page (see plan-terms-text). Without a
 * provider the applied defaults are used.
 *
 * @module lib/context/plan-terms-context
 */

'use client';

import { createContext, useContext, useMemo } from 'react';

import {
  DEFAULT_PLAN_TERMS,
  type PlanTerms,
} from '@/lib/billing/plan-terms-text';

const PlanTermsContext = createContext<PlanTerms>(DEFAULT_PLAN_TERMS);

export function PlanTermsProvider({
  terms,
  children,
}: {
  terms: PlanTerms;
  children: React.ReactNode;
}): React.ReactElement {
  const { trialDays, maxAlerts } = terms;
  const value = useMemo(
    () => ({ trialDays, maxAlerts }),
    [trialDays, maxAlerts]
  );
  return (
    <PlanTermsContext.Provider value={value}>
      {children}
    </PlanTermsContext.Provider>
  );
}

export function usePlanTerms(): PlanTerms {
  return useContext(PlanTermsContext);
}
