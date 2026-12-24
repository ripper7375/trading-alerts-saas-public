'use client';

/**
 * Small shared pieces of the Reseller admin console (Milestone 3): a status badge, a labelled
 * field, a plain dialog, and the Step-Up dialog that reuses the payout `PayoutStepUpCodeField`.
 */

import React, { useState } from 'react';

import {
  PayoutStepUpCodeField,
  isStepUpCode,
} from '@/app/admin/disbursement/batches/payout-step-up';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

import { STATUS_TONE } from './api';

export function StatusBadge({
  status,
}: {
  status: string;
}): React.ReactElement {
  return (
    <span
      className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${
        STATUS_TONE[status] ?? 'bg-slate-100 text-slate-700'
      }`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export const selectClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground';

export function ErrorLine({
  message,
}: {
  message: string | null;
}): React.ReactElement | null {
  return message ? (
    <p role="alert" className="text-sm text-red-600">
      {message}
    </p>
  ) : null;
}

/**
 * Shown on the screens that pay a reseller. Withholding tax is not built (owner, 2026-12-24,
 * Phase 1): see "Reseller payments: withholding tax" in `.claude/state/waiting-on.md`.
 */
export function WhtNotice(): React.ReactElement {
  return (
    <p
      data-testid="wht-notice"
      className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-foreground"
    >
      Withholding tax (WHT) is not calculated or deducted yet: a payment goes
      out in full. Ask your accountant whether it needs WHT before you send it,
      and handle that by hand. A WHT system (calculation, deduction,
      certificates, Revenue Department filing) is still to be built.
    </p>
  );
}

interface ActionDialogProps {
  open: boolean;
  title: string;
  description?: string;
  submitLabel: string;
  destructive?: boolean;
  /** Needs a fresh authenticator code (Step-Up); `onSubmit` then receives it. */
  stepUp?: boolean;
  submitDisabled?: boolean;
  children?: React.ReactNode;
  onClose: () => void;
  /** Resolves to an error message to show, or null when it worked (the dialog then closes). */
  onSubmit: (stepUpCode: string) => Promise<string | null>;
}

/** A dialog with an optional Step-Up code field; the one place that submits a privileged form. */
export function ActionDialog({
  open,
  title,
  description,
  submitLabel,
  destructive = false,
  stepUp = false,
  submitDisabled = false,
  children,
  onClose,
  onSubmit,
}: ActionDialogProps): React.ReactElement {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = (): void => {
    setCode('');
    setError(null);
    onClose();
  };

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const message = await onSubmit(code);
    setBusy(false);
    if (message) {
      setError(message);
      // an authenticator code is good once: ask for a new one after any refusal
      setCode('');
    } else {
      close();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="space-y-3">
          {children}
          {stepUp ? (
            <PayoutStepUpCodeField value={code} onChange={setCode} />
          ) : null}
          <ErrorLine message={error} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            disabled={busy || submitDisabled || (stepUp && !isStepUpCode(code))}
            onClick={() => void submit()}
          >
            {busy ? 'Working...' : submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
