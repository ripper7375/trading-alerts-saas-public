'use client';

/**
 * The accounts of a free sample cluster finding (order T2b): what each one's sample is, and
 * ending or restoring one after a confirmation with a written reason. The server decides what
 * is allowed, and checks it again when the button is pressed.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Users } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useLocale } from '@/lib/context/locale-context';
import type {
  SampleClusterView,
  SampleMember,
  SampleMemberState,
} from '@/lib/sample-code/cluster-actions';

/** The server refuses a shorter one. */
const MIN_REASON_LENGTH = 10;

type Action = 'end' | 'restore';

interface Pending {
  action: Action;
  member: SampleMember;
}

export function SampleClusterMembers({
  alertId,
}: {
  alertId: string;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const [view, setView] = useState<SampleClusterView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const base = `/api/admin/fraud-alerts/${alertId}`;

  const load = useCallback(async (): Promise<void> => {
    const failed = t(
      'admin.fraud.sample_load_failed',
      'Failed to read the accounts'
    );
    try {
      const response = await fetch(`${base}/samples`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || failed);
      setView(data);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : failed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (action: Action, member: SampleMember): void => {
    setPending({ action, member });
    setReason('');
    setActionError(null);
  };

  const confirm = async (): Promise<void> => {
    if (!pending) return;
    setSaving(true);
    setActionError(null);
    const failed = t(
      'admin.fraud.sample_action_failed',
      'The sample was not changed'
    );
    try {
      const response = await fetch(`${base}/${pending.action}-sample`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: pending.member.userId,
          reason: reason.trim(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || failed);
      setPending(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : failed);
    } finally {
      setSaving(false);
      // also after a refusal: the account may have changed since it was read
      await load();
    }
  };

  const stateWords: Record<SampleMemberState, string> = {
    RUNNING: t('admin.fraud.sample_running', 'Sample running'),
    ENDED: t('admin.fraud.sample_ended', 'Ended by Admin'),
    OVER: t('admin.fraud.sample_over', 'Sample finished'),
    NONE: t('admin.fraud.sample_none', 'No sample'),
  };
  const dateOf = (label: string, value: string | null): string | null =>
    value ? label.replace('{date}', formatDate(value)) : null;

  const ending = pending?.action === 'end';
  const who = pending?.member.email ?? pending?.member.userId ?? '';

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Users className="h-5 w-5" />
          {t('admin.fraud.sample_accounts', 'Accounts in this cluster')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {loadError && <p className="text-red-500">{loadError}</p>}

        {view && view.exemptReasons.length > 0 && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-foreground">
            {t(
              'admin.fraud.sample_exempt',
              'No sample here may be ended: {reasons}.'
            ).replace('{reasons}', view.exemptReasons.join(', '))}
          </p>
        )}

        {view?.members.map((member) => (
          <div
            key={member.userId}
            className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <p className="font-medium text-foreground">
                {member.email ?? member.userId}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">
                  {member.endedAutomatically
                    ? t('admin.fraud.sample_ended_auto', 'Ended automatically')
                    : stateWords[member.state]}
                </Badge>
                {member.suspendedAutomatically && (
                  <Badge variant="destructive">
                    {t(
                      'admin.fraud.sample_suspended_auto',
                      'Account suspended automatically'
                    )}
                  </Badge>
                )}
                {member.first && (
                  <Badge variant="secondary">
                    {t('admin.fraud.sample_first', 'First redemption')}
                  </Badge>
                )}
                <span>
                  {dateOf(
                    t('admin.fraud.sample_redeemed', 'Redeemed {date}'),
                    member.redeemedAt
                  )}
                </span>
                <span>
                  {dateOf(
                    t('admin.fraud.sample_ends', 'Sample period to {date}'),
                    member.endsAt
                  )}
                </span>
                {member.blocker && !member.first && (
                  <span>{member.blocker}</span>
                )}
              </div>
            </div>

            {member.canEnd && (
              <Button variant="outline" onClick={() => open('end', member)}>
                {t('admin.fraud.sample_end', 'End sample')}
              </Button>
            )}
            {member.canRestore && (
              <Button variant="outline" onClick={() => open('restore', member)}>
                {t('admin.fraud.sample_restore', 'Restore sample')}
              </Button>
            )}
          </div>
        ))}

        <p className="text-xs text-muted-foreground">
          {t(
            'admin.fraud.sample_ban_elsewhere',
            'Banning is not done here. It has a notice and an appeal on'
          )}{' '}
          <Link href="/admin/user-ban" className="underline">
            {t('admin.fraud.sample_user_ban', 'User Ban')}
          </Link>
          .
        </p>
      </CardContent>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(next: boolean) => {
          if (!next) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {ending
                ? t(
                    'admin.fraud.sample_end_title',
                    "End this account's free sample?"
                  )
                : t(
                    'admin.fraud.sample_restore_title',
                    "Restore this account's free sample?"
                  )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {(ending
                ? t(
                    'admin.fraud.sample_end_desc',
                    '{email} goes to the Free plan now and gets a notice. You can restore it until the original end date.'
                  )
                : t(
                    'admin.fraud.sample_restore_desc',
                    '{email} gets PRO again until the original end date, and a notice.'
                  )
              ).replace('{email}', who)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="sample-action-reason">
              {t(
                'admin.fraud.sample_reason',
                'Reason (at least 10 characters)'
              )}
            </Label>
            <Textarea
              id="sample-action-reason"
              value={reason}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          {actionError && <p className="text-sm text-red-500">{actionError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <Button
              variant={ending ? 'destructive' : 'default'}
              disabled={saving || reason.trim().length < MIN_REASON_LENGTH}
              onClick={() => void confirm()}
            >
              {ending
                ? t('admin.fraud.sample_end_confirm', 'End this sample')
                : t(
                    'admin.fraud.sample_restore_confirm',
                    'Restore this sample'
                  )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
