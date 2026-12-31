'use client';

/**
 * What a buyer sees about a code besides success (claim on redeem, Stage 1): the warnings with the
 * seller's directory card and a report form, and the waiting state of a registered code.
 *
 * No price, amount or settlement reference is ever shown.
 *
 * @module components/reseller/redeem-notices
 */

import Link from 'next/link';
import { useState } from 'react';

import { DirectoryCard } from '@/components/reseller/directory/directory-card';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import type { ClaimStatusDto } from '@/lib/reseller/claims';
import type { SellerCard } from '@/lib/reseller/directory';

const SUPPORT_MAILTO = 'mailto:support@davintrade.app';

/** Chat apps are brand names: not translated. */
const CHANNELS = [
  ['LINE', 'LINE'],
  ['TELEGRAM', 'Telegram'],
  ['WHATSAPP', 'WhatsApp'],
  ['ZALO', 'Zalo'],
  ['MESSENGER', 'Messenger'],
] as const;

export type WarningKind = 'NOT_FOUND' | 'CANCELLED' | 'USED';

/** What the report is about: the text typed, or the buyer's own claim. */
export type ReportTarget = { rawCode: string } | { codeId: string };

const fieldClass =
  'w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground';

export function SellerBlock({
  seller,
  typed,
}: {
  seller: SellerCard | null;
  /** The handle was read from typed text, not from our records. */
  typed: boolean;
}): React.ReactElement | null {
  const { t } = useLocale();
  if (!seller) {
    if (!typed) return null;
    return (
      <div className="space-y-1 text-sm text-foreground">
        <p>
          {t(
            'redeem.warning.no_seller',
            'No authorized reseller has this name.'
          )}
        </p>
        <Link href="/reseller/directory" className="underline">
          {t('redeem.warning.directory_link', 'Search the Reseller Directory')}
        </Link>
      </div>
    );
  }
  const { formerContact, hasReviewsPage, ...item } = seller;
  return (
    <div className="space-y-2 text-sm text-foreground">
      {typed && item.status === 'VERIFIED_ACTIVE' ? (
        <p className="font-medium">
          {t(
            'redeem.warning.official_channel',
            'Contact this reseller only through the channel shown here. If you paid a different chat account, your seller was probably posing as them.'
          )}
        </p>
      ) : null}
      <ul>
        <DirectoryCard item={item} />
      </ul>
      {hasReviewsPage ? (
        <Link
          href={`/reseller/directory/${item.partnerHandle}`}
          className="inline-block underline"
        >
          {t('reseller.reviews.see', 'See reviews')}
        </Link>
      ) : null}
      {formerContact ? (
        <p>
          {t(
            'redeem.warning.former_contact',
            'No longer authorized; contact only about a refund.'
          )}{' '}
          <span dir="ltr" className="break-all font-mono">
            {formerContact.publicContactChannel}{' '}
            {formerContact.publicContactHandle}
          </span>
        </p>
      ) : null}
    </div>
  );
}

function ReportForm({
  target,
  onReported,
}: {
  target: ReportTarget;
  onReported?: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [seller, setSeller] = useState('');
  const [channel, setChannel] = useState('');
  const [note, setNote] = useState('');
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done' | 'failed'>(
    'idle'
  );

  const send = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (phase === 'sending' || seller.trim() === '') return;
    setPhase('sending');
    try {
      const response = await fetch('/api/reseller/code-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...target,
          sellerContact: seller.trim(),
          ...(channel ? { channel } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      setPhase(response.ok ? 'done' : 'failed');
      if (response.ok) onReported?.();
    } catch {
      setPhase('failed');
    }
  };

  if (phase === 'done') {
    return (
      <p className="text-sm font-medium text-foreground" role="status">
        {t('redeem.report.done', 'Thank you. DavinTrade will look into it.')}
      </p>
    );
  }

  return (
    <form
      onSubmit={(event) => void send(event)}
      className="space-y-2 border-t border-border pt-3"
    >
      <p className="text-sm font-semibold text-foreground">
        {t('redeem.report.title', 'Report this code')}
      </p>
      <label className="block space-y-1 text-sm text-foreground">
        <span>{t('redeem.report.seller', "Seller's name or chat handle")}</span>
        <input
          className={fieldClass}
          value={seller}
          onChange={(event) => setSeller(event.target.value)}
          maxLength={100}
          required
        />
      </label>
      <label className="block space-y-1 text-sm text-foreground">
        <span>
          {t('redeem.report.channel', 'Where did you deal with them?')}
        </span>
        <select
          className={fieldClass}
          value={channel}
          onChange={(event) => setChannel(event.target.value)}
        >
          <option value="">
            {t('redeem.report.channel_other', 'Not one of these')}
          </option>
          {CHANNELS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1 text-sm text-foreground">
        <span>{t('redeem.report.note', 'Anything else (optional)')}</span>
        <textarea
          className={fieldClass}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={500}
          rows={2}
        />
      </label>
      {phase === 'failed' ? (
        <p className="text-sm text-red-600">
          {t(
            'redeem.report.error',
            'The report could not be sent. Please try again later.'
          )}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="outline"
        disabled={phase === 'sending' || seller.trim() === ''}
      >
        {phase === 'sending'
          ? t('redeem.report.sending', 'Sending...')
          : t('redeem.report.submit', 'Send report')}
      </Button>
    </form>
  );
}

export function CodeWarning({
  kind,
  typedCode,
  seller,
  target,
  onReported,
}: {
  kind: WarningKind;
  /** The text the buyer entered, shown back for comparison (unknown codes). */
  typedCode?: string;
  seller: SellerCard | null;
  target: ReportTarget;
  /** Called once a report was accepted: it may have opened a problem case. */
  onReported?: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const copy = {
    NOT_FOUND: [
      t('redeem.warning.fake_title', 'Possible fake code'),
      t(
        'redeem.warning.fake_body',
        'DavinTrade never issued this code: {code}. Compare it character by character with what you received. If it matches, the code is fake. Do not pay this seller again.'
      ).replace('{code}', typedCode ?? ''),
    ],
    CANCELLED: [
      t('redeem.warning.cancelled_title', 'Code cancelled'),
      t(
        'redeem.warning.cancelled_body',
        'This code can no longer be used. Do not pay for it again. Contact your reseller for a replacement or a refund.'
      ),
    ],
    USED: [
      t('redeem.warning.used_title', 'Code already used'),
      t(
        'redeem.warning.used_body',
        'Another account used this code. Your seller may have sold it twice. Do not pay again. If that was your own other account, sign in with it.'
      ),
    ],
  } as const;
  const [title, body] = copy[kind];

  return (
    <div
      role="alert"
      data-testid="redeem-warning"
      className="space-y-3 rounded-lg border-2 border-red-500 bg-card p-4 text-start"
    >
      <h2 className="text-lg font-bold text-red-600">{title}</h2>
      <p className="break-words text-sm text-foreground">{body}</p>
      <p className="text-sm font-medium text-foreground">
        {t(
          'redeem.warning.new_code',
          'Ask your reseller for a new code and enter it here.'
        )}
      </p>
      <SellerBlock seller={seller} typed={kind === 'NOT_FOUND'} />
      <ReportForm target={target} onReported={onReported} />
      <a href={SUPPORT_MAILTO} className="text-sm underline">
        {t('redeem.warning.support', 'Contact support')}
      </a>
    </div>
  );
}

/** A registered code: waiting, or cancelled. `claim` null: registered, details unavailable. */
export function ClaimNotice({
  claim,
  onReported,
}: {
  claim: ClaimStatusDto | null;
  onReported?: () => void;
}): React.ReactElement {
  const { t, formatDateTime } = useLocale();

  if (claim?.state === 'CLOSED') {
    return (
      <CodeWarning
        kind="CANCELLED"
        seller={claim.seller}
        target={{ codeId: claim.codeId }}
        onReported={onReported}
      />
    );
  }

  const time = claim?.expectedAt ? formatDateTime(claim.expectedAt) : '';
  let message = '';
  if (claim?.state === 'CHECKING') {
    message = t(
      'redeem.waiting.checking',
      'Payment is being checked. Expected activation: {time}.'
    ).replace('{time}', time);
  } else if (claim?.state === 'DELAYED') {
    message = t(
      'redeem.waiting.late',
      'Still being checked. This is taking longer than usual.'
    );
  } else if (claim?.state === 'AWAITING_PAYMENT') {
    message = t(
      'redeem.waiting.unpaid',
      'Your reseller has not paid yet. If they pay before {payBy}, activation is about {time}.'
    )
      .replace('{payBy}', claim.payBy ? formatDateTime(claim.payBy) : '')
      .replace('{time}', time);
  } else if (claim?.state === 'BLOCKED') {
    message = t(
      'redeem.waiting.blocked',
      'Your code is paid but could not be activated. Enter it again when your current plan has ended.'
    );
  }

  return (
    <div
      role="status"
      data-testid="claim-waiting"
      className="space-y-3 rounded-lg border-2 border-amber-500 bg-card p-4 text-start"
    >
      <h2 className="text-lg font-bold text-foreground">
        {t('redeem.waiting.title', 'Code registered, waiting for activation')}
      </h2>
      {claim ? (
        <p className="text-xs text-muted-foreground">
          {t('redeem.waiting.code', 'Code ending {last4}').replace(
            '{last4}',
            claim.codeLast4
          )}
        </p>
      ) : null}
      {message ? <p className="text-sm text-foreground">{message}</p> : null}
      <SellerBlock seller={claim?.seller ?? null} typed={false} />
    </div>
  );
}
