'use client';

import React from 'react';

export interface ProofFacts {
  referenceId: string;
  declaredPaidAt: string;
  isLateProof: boolean;
  isDuplicate: boolean;
  riskTier: string | null;
  editorSoftware: boolean;
  paidBeforeOrder: boolean;
  hasFile: boolean;
}

const Flag = ({
  tone,
  children,
}: {
  tone: 'red' | 'amber';
  children: React.ReactNode;
}): React.ReactElement => (
  <span
    className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${
      tone === 'red' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
    }`}
  >
    {children}
  </span>
);

/** Why an order needs a person: risk, late, duplicate and file flags. */
export function ProofFlags({
  proof,
}: {
  proof: ProofFacts | null;
}): React.ReactElement | null {
  if (!proof) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {proof.riskTier === 'HIGH' ? <Flag tone="red">HIGH RISK</Flag> : null}
      {proof.isLateProof ? <Flag tone="amber">LATE PROOF</Flag> : null}
      {proof.isDuplicate ? <Flag tone="red">Duplicate</Flag> : null}
      {proof.editorSoftware ? <Flag tone="amber">Edited file</Flag> : null}
      {proof.paidBeforeOrder ? (
        <Flag tone="amber">Paid before order</Flag>
      ) : null}
    </span>
  );
}
