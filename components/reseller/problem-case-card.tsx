'use client';

/**
 * A buyer's problem cases on `/redeem` (steps 4.5 and 6.5): the appeal date, the payment slip, the
 * appeal to DavinTrade, the answer and the DavinTrade code.
 *
 * No price, amount or settlement reference is ever shown.
 *
 * @module components/reseller/problem-case-card
 */

import { useCallback, useEffect, useState } from 'react';

import { SellerBlock } from '@/components/reseller/redeem-notices';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import type { ProblemCaseDto } from '@/lib/reseller/problem-cases';

const LIST = '/api/reseller/problem-cases';
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 1000;
const MAX_SLIP_BYTES = 4 * 1024 * 1024;

function SlipForm({
  item,
  onDone,
}: {
  item: ProblemCaseDto;
  onDone: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [file, setFile] = useState<File | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'sending' | 'failed'>('idle');
  const consentId = `slip-consent-${item.id}`;

  const upload = async (): Promise<void> => {
    if (!file || !agreed || phase === 'sending') return;
    if (file.size > MAX_SLIP_BYTES) {
      setPhase('failed');
      return;
    }
    setPhase('sending');
    const form = new FormData();
    form.set('file', file);
    form.set('consent', 'true');
    try {
      const res = await fetch(`${LIST}/${item.id}/slip`, {
        method: 'POST',
        body: form,
      });
      setPhase(res.ok ? 'idle' : 'failed');
      if (res.ok) onDone();
    } catch {
      setPhase('failed');
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-foreground">
        {t('redeem.case.slip_title', 'Your payment slip')}
      </p>
      {item.hasSlip ? (
        <p className="text-sm text-foreground">
          {t(
            'redeem.case.slip_attached',
            'Payment slip attached. You can replace it.'
          )}
        </p>
      ) : null}
      <label className="block space-y-1 text-sm text-foreground">
        <span>
          {t(
            'redeem.case.slip_choose',
            'Choose an image (JPEG, PNG or WebP, at most 4 MB)'
          )}
        </span>
        <input
          type="file"
          data-testid="slip-file"
          accept="image/jpeg,image/png,image/webp"
          className="block w-full text-sm"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      <div className="flex items-start gap-2">
        <input
          id={consentId}
          type="checkbox"
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
          className="mt-1 h-4 w-4 shrink-0 accent-primary"
        />
        <label htmlFor={consentId} className="text-xs text-muted-foreground">
          {t(
            'redeem.case.slip_consent',
            'I agree that DavinTrade keeps this image to review my case. Only DavinTrade admins can see it, and it is deleted 90 days after the case is closed.'
          )}
        </label>
      </div>
      {phase === 'failed' ? (
        <p role="alert" className="text-sm text-red-600">
          {t(
            'redeem.case.slip_error',
            'The image could not be uploaded. Check that it is a JPEG, PNG or WebP of at most 4 MB.'
          )}
        </p>
      ) : null}
      <Button
        type="button"
        variant="outline"
        disabled={!file || !agreed || phase === 'sending'}
        onClick={() => void upload()}
      >
        {t('redeem.case.slip_upload', 'Attach payment slip')}
      </Button>
    </div>
  );
}

function AppealForm({
  item,
  onDone,
}: {
  item: ProblemCaseDto;
  onDone: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [message, setMessage] = useState('');
  const [phase, setPhase] = useState<'idle' | 'sending' | 'failed'>('idle');
  const ready = item.hasSlip && message.trim().length >= MESSAGE_MIN;

  const send = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!ready || phase === 'sending') return;
    setPhase('sending');
    try {
      const res = await fetch(`${LIST}/${item.id}/appeal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: message.trim() }),
      });
      setPhase(res.ok ? 'idle' : 'failed');
      if (res.ok) onDone();
    } catch {
      setPhase('failed');
    }
  };

  return (
    <form
      onSubmit={(event) => void send(event)}
      className="space-y-2 border-t border-border pt-3"
    >
      <p className="text-sm font-semibold text-foreground">
        {t('redeem.case.appeal_title', 'Appeal the activation')}
      </p>
      {item.hasSlip ? null : (
        <p className="text-sm text-foreground">
          {t(
            'redeem.case.appeal_need_slip',
            'Attach your payment slip to appeal.'
          )}
        </p>
      )}
      <label className="block space-y-1 text-sm text-foreground">
        <span>
          {t('redeem.case.appeal_label', 'Tell DavinTrade what happened')}
        </span>
        <textarea
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          maxLength={MESSAGE_MAX}
          rows={4}
        />
      </label>
      {phase === 'failed' ? (
        <p role="alert" className="text-sm text-red-600">
          {t(
            'redeem.case.appeal_error',
            'The appeal could not be sent. Please try again.'
          )}
        </p>
      ) : null}
      <Button type="submit" disabled={!ready || phase === 'sending'}>
        {t('redeem.case.appeal_send', 'Send appeal')}
      </Button>
    </form>
  );
}

function CaseCard({
  item,
  onChange,
}: {
  item: ProblemCaseDto;
  onChange: () => void;
}): React.ReactElement {
  const { t, formatDateTime } = useLocale();
  const [copied, setCopied] = useState(false);

  const copy = async (code: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const reopen = async (): Promise<void> => {
    const res = await fetch(`${LIST}/${item.id}/reopen`, {
      method: 'POST',
    }).catch(() => null);
    if (res?.ok) onChange();
  };

  const live = item.status === 'OPEN' || item.status === 'APPEALED';

  return (
    <section
      data-testid="problem-case"
      className="space-y-3 rounded-lg border border-border bg-card p-4 text-start"
    >
      <h2 className="text-base font-bold text-foreground">
        {item.codeLast4
          ? t('redeem.case.title', 'Problem with code ending {last4}').replace(
              '{last4}',
              item.codeLast4
            )
          : t('redeem.case.title_plain', 'Problem with your code')}
      </h2>

      {live ? (
        <SellerBlock seller={item.seller} typed={item.sellerTyped} />
      ) : null}

      {item.status === 'OPEN' && !item.canAppeal ? (
        <p className="text-sm text-foreground">
          {t(
            'redeem.case.appeal_date',
            'If you still have no working code by {date}, you can appeal here.'
          ).replace('{date}', formatDateTime(item.appealFrom))}
        </p>
      ) : null}

      {item.status === 'APPEALED' ? (
        <p role="status" className="text-sm font-medium text-foreground">
          {t(
            'redeem.case.waiting_admin',
            'Your appeal is with DavinTrade. We will e-mail you the answer.'
          )}
        </p>
      ) : null}

      {item.status === 'OPEN' ? (
        <SlipForm item={item} onDone={onChange} />
      ) : null}

      {item.status === 'OPEN' && item.canAppeal ? (
        <AppealForm item={item} onDone={onChange} />
      ) : null}

      {item.status === 'REJECTED' ? (
        <p className="break-words text-sm text-foreground">
          {t(
            'redeem.case.rejected',
            'Your appeal was not accepted: {reason}'
          ).replace('{reason}', item.decisionReason ?? '')}
        </p>
      ) : null}

      {item.status === 'GRANTED' && item.replacementRedeemed ? (
        <p className="text-sm text-foreground">
          {t('redeem.case.used', 'You have used this code.')}
        </p>
      ) : null}

      {item.status === 'GRANTED' &&
      !item.replacementRedeemed &&
      item.replacementCode ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">
            {t(
              'redeem.case.granted',
              'Your appeal was accepted. Enter this code in the box above to activate {days} days of PRO:'
            ).replace('{days}', String(item.replacementDays ?? ''))}
          </p>
          <p dir="ltr" className="break-all font-mono text-lg text-foreground">
            {item.replacementCode}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void copy(item.replacementCode as string)}
          >
            {copied
              ? t('redeem.case.copied', 'Copied')
              : t('redeem.case.copy', 'Copy code')}
          </Button>
        </div>
      ) : null}

      {item.status === 'RESOLVED' ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground">
            {item.canReopen
              ? t(
                  'redeem.case.resolved',
                  'Closed: a new code from this reseller worked.'
                )
              : t(
                  'redeem.case.resolved_own',
                  'Closed: your code was activated.'
                )}
          </p>
          {item.canReopen ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void reopen()}
            >
              {t('redeem.case.reopen', 'That was not the replacement')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Every case of the signed-in buyer. `refreshKey` changes when the page may have opened one. */
export function ProblemCases({
  refreshKey,
}: {
  refreshKey: number;
}): React.ReactElement | null {
  const [cases, setCases] = useState<ProblemCaseDto[]>([]);

  const load = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch(LIST, { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as { cases?: ProblemCaseDto[] };
      setCases(body.cases ?? []);
    } catch {
      // the rest of the page works without the cases
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (cases.length === 0) return null;
  return (
    <div className="space-y-4">
      {cases.map((item) => (
        <CaseCard key={item.id} item={item} onChange={() => void load()} />
      ))}
    </div>
  );
}
