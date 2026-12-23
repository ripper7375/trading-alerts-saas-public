'use client';

/**
 * The reseller's free sample codes (free sample codes M5): status, expiry, copying the code or the
 * share link, and marking one handed out. The answer carries nothing about who redeemed a code
 * except the date; "converted with you" is a total only.
 */

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocale } from '@/lib/context/locale-context';
import type {
  ResellerSampleDto,
  ResellerSampleListDto,
} from '@/lib/sample-code/reporting';

import { CODE_STATUS_LABELS, labelOf } from './labels';

export function SamplesTab(): React.ReactElement {
  const { t, formatDate } = useLocale();
  const [data, setData] = useState<ResellerSampleListDto | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const response = await fetch('/api/reseller/samples', {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(String(response.status));
      setData((await response.json()) as ResellerSampleListDto);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const copy = async (key: string, text: string): Promise<void> => {
    setError(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
    } catch {
      setError(
        t(
          'reseller.samples.copy_error',
          'Could not copy. Select the code and copy it by hand.'
        )
      );
    }
  };

  const save = async (sample: ResellerSampleDto): Promise<void> => {
    setBusy(true);
    setError(null);
    let ok = false;
    try {
      const response = await fetch(`/api/reseller/samples/${sample.id}`, {
        method: 'PATCH',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: note.trim() }),
      });
      ok = response.ok;
    } catch {
      ok = false;
    }
    setBusy(false);
    if (!ok) {
      setError(
        t(
          'reseller.samples.save_error',
          'The change could not be saved. Please try again.'
        )
      );
      return;
    }
    setEditing(null);
    await load();
  };

  if (!data) {
    return failed ? (
      <div className="space-y-3" role="alert">
        <p className="text-destructive">
          {t(
            'reseller.samples.load_error',
            'Your free samples could not be loaded. Please try again.'
          )}
        </p>
        <Button type="button" variant="outline" onClick={() => void load()}>
          {t('reseller.retry', 'Try again')}
        </Button>
      </div>
    ) : (
      <p className="text-muted-foreground">
        {t('reseller.samples.loading', 'Loading your free samples...')}
      </p>
    );
  }

  const counts = [
    [
      'issued',
      t('reseller.samples.count_issued', 'Issued'),
      data.counts.issued,
    ],
    [
      'available',
      t('reseller.samples.count_available', 'Available'),
      data.counts.available,
    ],
    [
      'redeemed',
      t('reseller.samples.count_redeemed', 'Redeemed'),
      data.counts.redeemed,
    ],
    [
      'converted',
      t('reseller.samples.count_converted', 'Converted with you'),
      data.counts.convertedWithYou,
    ],
  ] as const;

  return (
    <div className="space-y-6">
      <p
        className="rounded-md border border-border bg-muted p-4 font-medium text-foreground"
        data-testid="samples-reminder"
      >
        {t(
          'reseller.samples.reminder',
          'These codes are free. Never sell them or ask anyone to pay for one.'
        )}
      </p>

      <section className="space-y-2">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {counts.map(([key, label, value]) => (
            <div
              key={key}
              className="rounded-lg border border-border bg-card p-4"
            >
              <p className="text-xs text-muted-foreground">{label}</p>
              <p
                className="text-2xl font-bold text-foreground"
                data-testid={`samples-count-${key}`}
              >
                {value}
              </p>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {t(
            'reseller.samples.converted_hint',
            'Converted with you: people who started with one of your free samples and later redeemed one of your PRO passes.'
          )}
        </p>
      </section>

      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="text-lg font-semibold text-foreground">
          {t('reseller.samples.title', 'Your free samples')}
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">
          {t(
            'reseller.samples.intro',
            'Each code starts a short free PRO trial for someone who never had PRO.'
          )}
        </p>
        {error ? (
          <p role="alert" className="mb-3 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {data.samples.length === 0 ? (
          <p className="text-muted-foreground">
            {t('reseller.samples.empty', 'You have no free sample codes yet.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_label', 'No.')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_code', 'Code')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_status', 'Status')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.samples.col_expires', 'Expires on')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.samples.col_handed_out', 'Handed out')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.codes.col_redeemed', 'Redeemed on')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.samples.map((sample) => (
                  <tr
                    key={sample.id}
                    className="border-b border-border align-top last:border-0"
                  >
                    <td className="p-2">{sample.sequenceLabel}</td>
                    <td className="p-2">
                      <code>{sample.code}</code>
                      {sample.status === 'ACTIVE' ? (
                        <span className="mt-1 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void copy(`code:${sample.id}`, sample.code)
                            }
                          >
                            {copied === `code:${sample.id}`
                              ? t('reseller.copied', 'Copied')
                              : t('reseller.samples.copy_code', 'Copy code')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            // the code goes after `#`, which never reaches a server
                            onClick={() =>
                              void copy(
                                `link:${sample.id}`,
                                `${window.location.origin}/redeem#code=${sample.code}`
                              )
                            }
                          >
                            {copied === `link:${sample.id}`
                              ? t('reseller.copied', 'Copied')
                              : t('reseller.samples.copy_link', 'Copy link')}
                          </Button>
                        </span>
                      ) : null}
                    </td>
                    <td className="p-2">
                      {labelOf(t, CODE_STATUS_LABELS, sample.status)}
                    </td>
                    <td className="p-2">{formatDate(sample.expiresAt)}</td>
                    <td className="p-2">
                      {sample.handedOutAt
                        ? formatDate(sample.handedOutAt)
                        : '-'}
                      {sample.handedOutNote ? (
                        <span className="block text-xs text-muted-foreground">
                          {sample.handedOutNote}
                        </span>
                      ) : null}
                      {editing === sample.id ? (
                        <div className="mt-2 space-y-2">
                          <Input
                            aria-label={t(
                              'reseller.samples.note_label',
                              'Note (optional)'
                            )}
                            maxLength={80}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                          />
                          <p className="text-xs text-muted-foreground">
                            {t(
                              'reseller.samples.note_hint',
                              'A short label such as a campaign or channel. No names, e-mail addresses or phone numbers.'
                            )}
                          </p>
                          <span className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy}
                              onClick={() => void save(sample)}
                            >
                              {t('reseller.samples.save', 'Save')}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditing(null)}
                            >
                              {t('reseller.samples.cancel', 'Cancel')}
                            </Button>
                          </span>
                        </div>
                      ) : sample.status !== 'REVOKED' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="mt-1 block"
                          onClick={() => {
                            setNote(sample.handedOutNote ?? '');
                            setError(null);
                            setEditing(sample.id);
                          }}
                        >
                          {sample.handedOutAt
                            ? t('reseller.samples.edit_note', 'Edit note')
                            : t('reseller.samples.mark', 'Mark handed out')}
                        </Button>
                      ) : null}
                    </td>
                    <td className="p-2">
                      {sample.redeemedAt ? formatDate(sample.redeemedAt) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data.counts.issued > data.samples.length ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {t(
              'reseller.samples.truncated',
              'Only {count} codes are listed here.'
            ).replace('{count}', String(data.samples.length))}
          </p>
        ) : null}
      </section>
    </div>
  );
}
