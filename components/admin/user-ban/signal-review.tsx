'use client';

/**
 * The two answers to a Watchlist row (order UB-7d1): "Real" or "False positive", each with a note.
 * Nothing is done to the account.
 */

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  BAN_REASON_MAX,
  type BanReviewVerdict,
  type BanWatchRow,
} from '@/lib/admin/user-ban/types';

import type { ActionNotice } from './action-client';
import { ActionDialog, TextField } from './action-dialog';
import { enough, useSubmit } from './case-actions';

const API = '/api/admin/user-ban/watchlist';

const ANSWERS: Record<BanReviewVerdict, { label: string; effect: string }> = {
  real: {
    label: 'Real',
    effect: 'The account leaves the Watchlist until a newer signal arrives.',
  },
  false_positive: {
    label: 'False positive',
    effect:
      'The account’s score is cleared, so these signals count towards no threshold. It leaves the Watchlist until a newer signal arrives.',
  },
};

function ReviewDialog({
  row,
  verdict,
  onClose,
  onSettled,
}: {
  row: BanWatchRow;
  verdict: BanReviewVerdict;
  onClose: () => void;
  onSettled: (notice: ActionNotice) => void;
}): React.ReactElement {
  const [note, setNote] = useState('');
  const { busy, error, submit } = useSubmit({ onClose, onSettled });
  const { label, effect } = ANSWERS[verdict];

  return (
    <ActionDialog
      title={`${label}: ${row.maskedEmail}`}
      description={`${effect} The note is kept for good: do not paste request content into it.`}
      submitLabel={`Mark as ${label.toLowerCase()}`}
      ready={enough(note)}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() =>
        void submit(
          `${API}/${encodeURIComponent(row.userId)}/review`,
          { verdict, note: note.trim(), seenAt: row.lastAt },
          'Review saved.'
        )
      }
    >
      <TextField
        label="Note"
        value={note}
        onChange={setNote}
        maxLength={BAN_REASON_MAX}
      />
    </ActionDialog>
  );
}

export function ReviewButtons({
  row,
  onSettled,
}: {
  row: BanWatchRow;
  onSettled: (notice: ActionNotice) => void;
}): React.ReactElement {
  const [asking, setAsking] = useState<BanReviewVerdict | null>(null);

  return (
    <div className="flex flex-col items-start gap-2">
      {(['real', 'false_positive'] as const).map((verdict) => (
        <Button
          key={verdict}
          size="sm"
          variant="outline"
          aria-label={`${ANSWERS[verdict].label}: ${row.userId}`}
          onClick={() => setAsking(verdict)}
        >
          {ANSWERS[verdict].label}
        </Button>
      ))}
      {asking && (
        <ReviewDialog
          row={row}
          verdict={asking}
          onClose={() => setAsking(null)}
          onSettled={onSettled}
        />
      )}
    </div>
  );
}
