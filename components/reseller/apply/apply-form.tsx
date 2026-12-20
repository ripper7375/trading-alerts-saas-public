'use client';

import { useMemo, useRef, useState } from 'react';

import { useTurnstile } from '@/components/auth/turnstile-widget';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useLocale } from '@/lib/context/locale-context';
import {
  MAX_DOCUMENT_BYTES,
  MESSAGING_CHANNELS,
  type DocumentKind,
} from '@/lib/reseller/application-constants';
import {
  DIAL_CODES,
  thaiIdLooksWrong,
} from '@/lib/reseller/application-scoring';

import { ApplyReceived } from './apply-status';

const CHANNEL_NAMES: Record<(typeof MESSAGING_CHANNELS)[number], string> = {
  LINE: 'LINE',
  TELEGRAM: 'Telegram',
  WHATSAPP: 'WhatsApp',
  ZALO: 'Zalo',
  MESSENGER: 'Messenger',
};

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

const EMPTY = {
  fullLegalName: '',
  residentialAddress: '',
  country: 'TH',
  phone: '',
  messagingChannel: 'LINE',
  messagingHandle: '',
  secondaryMessagingChannel: '',
  secondaryMessagingHandle: '',
  idNumber: '',
  socialChannelUrls: '',
  registeredTronWallet: '',
  bankName: '',
  bankBranch: '',
  bankAccountHolder: '',
  bankAccountNumber: '',
  wiseAccount: '',
  skrillAccount: '',
  publicContactChannel: '',
  publicContactHandle: '',
  utilityBillIssuedOn: '',
};
type Field = keyof typeof EMPTY;

const SERVER_ERRORS: Record<string, [string, string]> = {
  FILE_TOO_LARGE: [
    'reseller.apply.error_file_size',
    'Each file must be 4 MB or smaller.',
  ],
  UNSUPPORTED_FILE: [
    'reseller.apply.error_file_type',
    'Upload a JPEG, PNG, WebP or PDF file.',
  ],
  BILL_TOO_OLD: [
    'reseller.apply.error_bill_old',
    'The utility bill must be at most 90 days old.',
  ],
  BILL_DATE_IN_FUTURE: [
    'reseller.apply.error_bill_future',
    'The bill date cannot be in the future.',
  ],
  UPLOAD_NOT_FOUND: [
    'reseller.apply.error_upload',
    'A document could not be found. Please submit again.',
  ],
  APPLICATION_OPEN: [
    'reseller.apply.error_open',
    'You already have an application under review.',
  ],
  RATE_LIMITED: [
    'reseller.apply.error_rate',
    'Too many attempts. Please try again later.',
  ],
  TOO_MANY_UPLOADS: [
    'reseller.apply.error_rate',
    'Too many attempts. Please try again later.',
  ],
  TURNSTILE_FAILED: [
    'reseller.apply.error_security',
    'The security check failed. Please try again.',
  ],
  INVALID_INPUT: ['reseller.apply.error_invalid', 'Please check these fields:'],
};

const selectClass =
  'h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground';
const areaClass =
  'min-h-20 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground';

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <fieldset className="space-y-4 rounded-lg border border-border p-4">
      <legend className="px-1 font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

function Row({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function ApplyForm({ email }: { email: string }): React.ReactElement {
  const { t, language } = useLocale();
  const turnstile = useTurnstile();
  const [form, setForm] = useState(EMPTY);
  const [files, setFiles] = useState<Partial<Record<DocumentKind, File>>>({});
  const [directory, setDirectory] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  // A file already stored is not sent again when the form is corrected and resubmitted.
  const uploaded = useRef(new Map<File, string>());

  const countries = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([language], { type: 'region' });
    } catch {
      names = null;
    }
    return Object.keys(DIAL_CODES).map((value) => ({
      value,
      label: names?.of(value) ?? value,
    }));
  }, [language]);

  const set =
    (field: Field) =>
    (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >
    ): void => {
      const { value } = event.target;
      setForm((current) => ({ ...current, [field]: value }));
    };

  const messageFor = (
    body: {
      code?: string;
      issues?: Array<{ path: string }>;
    } | null
  ): string => {
    const known = body?.code ? SERVER_ERRORS[body.code] : undefined;
    if (!known) {
      return t(
        'reseller.apply.error_generic',
        'Something went wrong. Please try again.'
      );
    }
    const fields = body?.issues?.map((issue) => issue.path).join(', ');
    return fields ? `${t(...known)} ${fields}` : t(...known);
  };

  const upload = async (
    document: DocumentKind,
    file: File
  ): Promise<string> => {
    const done = uploaded.current.get(file);
    if (done) return done;
    const data = new FormData();
    data.set('document', document);
    data.set('file', file);
    const res = await fetch('/api/reseller/apply/documents', {
      method: 'POST',
      body: data,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.uploadId) throw new Error(messageFor(body));
    uploaded.current.set(file, body.uploadId);
    return body.uploadId;
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const { id: idFile, bank: bankFile, poa: poaFile } = files;
    if (!idFile || !bankFile || !poaFile) return;
    if ([idFile, bankFile, poaFile].some((f) => f.size > MAX_DOCUMENT_BYTES)) {
      setError(t(...SERVER_ERRORS['FILE_TOO_LARGE']!));
      return;
    }
    setBusy(true);
    try {
      const idUploadId = await upload('id', idFile);
      const bankUploadId = await upload('bank', bankFile);
      const poaUploadId = await upload('poa', poaFile);
      const res = await fetch('/api/reseller/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          socialChannelUrls: form.socialChannelUrls
            .split(/\s+/)
            .filter(Boolean),
          publicDirectoryConsent: directory,
          idUploadId,
          bankUploadId,
          poaUploadId,
          pdpaConsentAccepted: consent,
          turnstileToken: turnstile.token ?? undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.verificationCode) {
        setCode(body.verificationCode);
        return;
      }
      if (body?.code === 'UPLOAD_NOT_FOUND') uploaded.current.clear();
      setError(messageFor(body));
      turnstile.reset();
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message
          ? failure.message
          : messageFor(null)
      );
    } finally {
      setBusy(false);
    }
  };

  if (code) return <ApplyReceived verificationCode={code} />;

  const optional = t('reseller.apply.optional', 'optional');
  const fileRules = t(
    'reseller.apply.file_rules',
    'JPEG, PNG, WebP or PDF, at most 4 MB.'
  );

  const input = (
    field: Field,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    hint?: string
  ): React.ReactElement => (
    <Row id={field} label={label} hint={hint}>
      <Input
        id={field}
        value={form[field]}
        onChange={set(field)}
        required
        maxLength={200}
        {...props}
      />
    </Row>
  );

  const channelSelect = (field: Field, label: string, empty: boolean) => (
    <Row id={field} label={label}>
      <select
        id={field}
        className={selectClass}
        value={form[field]}
        onChange={set(field)}
      >
        {empty ? <option value="">-</option> : null}
        {MESSAGING_CHANNELS.map((channel) => (
          <option key={channel} value={channel}>
            {CHANNEL_NAMES[channel]}
          </option>
        ))}
      </select>
    </Row>
  );

  const fileInput = (
    document: DocumentKind,
    label: string,
    hint: string
  ): React.ReactElement => (
    <Row id={`file-${document}`} label={label} hint={`${hint} ${fileRules}`}>
      <Input
        id={`file-${document}`}
        type="file"
        accept={ACCEPT}
        required
        onChange={(event) => {
          const file = event.target.files?.[0];
          setFiles((current) => ({ ...current, [document]: file }));
        }}
      />
    </Row>
  );

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">
          {t('reseller.apply.title', 'Apply to become a reseller')}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(
            'reseller.apply.intro',
            'Tell us who you are and attach three documents. We check every application by hand.'
          )}
        </p>
      </header>

      <form onSubmit={submit} className="space-y-6">
        <Section
          title={t('reseller.apply.section_a', 'A. You and your accounts')}
        >
          <Row
            id="contactEmail"
            label={t('reseller.apply.email', 'E-mail')}
            hint={t(
              'reseller.apply.email_hint',
              'Your verified account e-mail. It cannot be changed here.'
            )}
          >
            <Input id="contactEmail" value={email} readOnly disabled />
          </Row>
          {input(
            'fullLegalName',
            t(
              'reseller.apply.full_name',
              'Full legal name, as on your ID or passport'
            ),
            { autoComplete: 'name' }
          )}
          <Row
            id="residentialAddress"
            label={t('reseller.apply.address', 'Residential address')}
          >
            <textarea
              id="residentialAddress"
              className={areaClass}
              value={form.residentialAddress}
              onChange={set('residentialAddress')}
              required
              maxLength={500}
            />
          </Row>
          <Row id="country" label={t('reseller.apply.country', 'Country')}>
            <select
              id="country"
              className={selectClass}
              value={form.country}
              onChange={set('country')}
            >
              {countries.map((country) => (
                <option key={country.value} value={country.value}>
                  {country.label}
                </option>
              ))}
            </select>
          </Row>
          {input(
            'phone',
            t('reseller.apply.phone', 'Phone number'),
            {
              type: 'tel',
              dir: 'ltr',
              placeholder: `+${DIAL_CODES[form.country] ?? ''}`,
              maxLength: 30,
            },
            t(
              'reseller.apply.phone_hint',
              'Start with + and your country code.'
            )
          )}
          {channelSelect(
            'messagingChannel',
            t('reseller.apply.messaging_app', 'Main chat app'),
            false
          )}
          {input(
            'messagingHandle',
            t('reseller.apply.messaging_handle', 'Your ID or number on it'),
            { maxLength: 120 }
          )}
          {channelSelect(
            'secondaryMessagingChannel',
            `${t('reseller.apply.secondary_app', 'Second chat app')} (${optional})`,
            true
          )}
          {input(
            'secondaryMessagingHandle',
            `${t('reseller.apply.secondary_handle', 'Your ID or number on the second app')} (${optional})`,
            {
              required: Boolean(form.secondaryMessagingChannel),
              maxLength: 120,
            }
          )}
          {input(
            'idNumber',
            t('reseller.apply.id_number', 'National ID or passport number'),
            { dir: 'ltr', maxLength: 40, autoComplete: 'off' },
            form.idNumber && thaiIdLooksWrong(form.country, form.idNumber)
              ? t(
                  'reseller.apply.id_warning',
                  'This does not look like a valid Thai ID number. Please check it for typing mistakes.'
                )
              : undefined
          )}
          <Row
            id="socialChannelUrls"
            label={t(
              'reseller.apply.social_urls',
              'Links to your social channels'
            )}
            hint={t(
              'reseller.apply.social_urls_hint',
              'One https:// link per line, at most 5.'
            )}
          >
            <textarea
              id="socialChannelUrls"
              className={areaClass}
              dir="ltr"
              value={form.socialChannelUrls}
              onChange={set('socialChannelUrls')}
              required
            />
          </Row>
          {input(
            'registeredTronWallet',
            t(
              'reseller.apply.wallet',
              'Your TRC-20 wallet address (the one you will pay from)'
            ),
            {
              dir: 'ltr',
              pattern: 'T[1-9A-HJ-NP-Za-km-z]{33}',
              maxLength: 34,
              autoComplete: 'off',
            }
          )}
          {input(
            'bankName',
            t('reseller.apply.bank_name', 'Bank or wallet provider'),
            { maxLength: 120 }
          )}
          {input(
            'bankBranch',
            t('reseller.apply.bank_branch', 'Branch or bank code'),
            { maxLength: 120 }
          )}
          {input(
            'bankAccountHolder',
            t('reseller.apply.bank_holder', 'Account holder name')
          )}
          {input(
            'bankAccountNumber',
            t('reseller.apply.bank_account', 'Account number'),
            { dir: 'ltr', maxLength: 64, autoComplete: 'off' }
          )}
          {input('wiseAccount', `Wise (${optional})`, { required: false })}
          {input('skrillAccount', `Skrill (${optional})`, { required: false })}

          <div className="space-y-2 rounded-md bg-muted p-3">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={directory}
                onChange={(event) => setDirectory(event.target.checked)}
              />
              <span>
                {t(
                  'reseller.apply.directory_consent',
                  'I agree to be listed in a public directory of resellers if I am approved.'
                )}
              </span>
            </label>
            <p className="text-xs text-muted-foreground">
              {t(
                'reseller.apply.directory_hint',
                'Your name, phone number, address, ID and review score are never shown publicly.'
              )}
            </p>
            {directory ? (
              <>
                {channelSelect(
                  'publicContactChannel',
                  `${t('reseller.apply.directory_app', 'Public contact app')} (${optional})`,
                  true
                )}
                {input(
                  'publicContactHandle',
                  `${t('reseller.apply.directory_handle', 'Public business handle')} (${optional})`,
                  { required: false, maxLength: 120 }
                )}
              </>
            ) : null}
          </div>
        </Section>

        <Section
          title={t('reseller.apply.section_b', 'B. National ID or passport')}
        >
          {fileInput(
            'id',
            t('reseller.apply.doc_id', 'Photo or scan of your ID or passport'),
            t(
              'reseller.apply.doc_id_hint',
              'Thai national ID: cover your religion and blood type before uploading.'
            )
          )}
        </Section>

        <Section title={t('reseller.apply.section_c', 'C. Bank account')}>
          {fileInput(
            'bank',
            t(
              'reseller.apply.doc_bank',
              'Bank book cover, bank statement or banking-app account screen'
            ),
            t(
              'reseller.apply.doc_bank_hint',
              'It must show the bank name, branch or code, account holder name and account number.'
            )
          )}
        </Section>

        <Section title={t('reseller.apply.section_d', 'D. Proof of address')}>
          {fileInput(
            'poa',
            t('reseller.apply.doc_poa', 'Utility bill'),
            t(
              'reseller.apply.doc_poa_hint',
              'Electricity, water, phone or internet bill from the last 90 days.'
            )
          )}
          {input(
            'utilityBillIssuedOn',
            t('reseller.apply.bill_date', 'Date printed on the bill'),
            { type: 'date' }
          )}
        </Section>

        <Section
          title={t('reseller.apply.pdpa_title', 'Your personal data (PDPA)')}
        >
          <ul className="list-disc space-y-1 ps-5 text-sm">
            <li>
              {t(
                'reseller.apply.pdpa_purpose',
                'Why we collect it: to check your identity, verify payouts, prevent fraud, meet legal and dispute duties, and answer law enforcement when there is a subpoena or court order.'
              )}
            </li>
            <li>
              {t(
                'reseller.apply.pdpa_security',
                'How we protect it: personal details are encrypted (AES-256-GCM) and documents are kept in private storage. Access by our staff is logged.'
              )}
            </li>
            <li>
              {t(
                'reseller.apply.pdpa_retention',
                'How long: if we reject your application, your documents and identity details are deleted 90 days after the decision. If you become a reseller, we keep them for as long as the partnership and the law require. We keep your e-mail, channel links, wallet address and file fingerprints to prevent repeat fraud.'
              )}
            </li>
            <li>
              {t(
                'reseller.apply.pdpa_rights',
                'Your rights: you can ask to see, correct or delete your data by contacting DavinTrade support.'
              )}
            </li>
          </ul>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={consent}
              required
              onChange={(event) => setConsent(event.target.checked)}
            />
            <span>
              {t(
                'reseller.apply.pdpa_checkbox',
                'I consent to DavinTrade collecting and using my personal data and documents as described above.'
              )}
            </span>
          </label>
        </Section>

        {turnstile.widget}
        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          disabled={busy || !consent || !turnstile.ready}
          className="w-full"
        >
          {busy
            ? t('reseller.apply.submitting', 'Sending your application...')
            : t('reseller.apply.submit', 'Submit application')}
        </Button>
      </form>
    </main>
  );
}
