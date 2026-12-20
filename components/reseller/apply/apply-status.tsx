'use client';

import Link from 'next/link';

import { useLocale } from '@/lib/context/locale-context';

export type ApplyNoticeReason =
  | 'email'
  | 'disabled'
  | 'deactivated'
  | 'approved';

const NOTICES: Record<ApplyNoticeReason, [string, string]> = {
  email: [
    'reseller.apply.notice_email',
    'Verify your e-mail address first. Use the link we sent you when you registered, then come back to this page.',
  ],
  disabled: [
    'reseller.apply.notice_disabled',
    'Reseller applications are closed right now. Please try again later.',
  ],
  deactivated: [
    'reseller.apply.notice_deactivated',
    'This account is deactivated. Please contact DavinTrade support.',
  ],
  approved: [
    'reseller.apply.notice_approved',
    'Your application has been approved. We will contact you about the next step.',
  ],
};

function Shell({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const { t } = useLocale();
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-12">
      <h1 className="text-2xl font-semibold">
        {t('reseller.apply.title', 'Apply to become a reseller')}
      </h1>
      {children}
      <Link href="/dashboard" className="inline-block text-sm underline">
        {t('reseller.apply.back', 'Back to your dashboard')}
      </Link>
    </main>
  );
}

export function ApplyNotice({
  reason,
}: {
  reason: ApplyNoticeReason;
}): React.ReactElement {
  const { t } = useLocale();
  const [key, fallback] = NOTICES[reason];
  return (
    <Shell>
      <p>{t(key, fallback)}</p>
    </Shell>
  );
}

/** The confirmation: the code to send back, from any of the chat apps the applicant gave. */
export function ApplyReceived({
  verificationCode,
}: {
  verificationCode: string;
}): React.ReactElement {
  const { t } = useLocale();
  return (
    <Shell>
      <p>
        {t(
          'reseller.apply.received_title',
          'We have received your application.'
        )}
      </p>
      <div className="rounded-lg border border-border p-4 text-center">
        <p className="text-sm text-muted-foreground">
          {t('reseller.apply.received_code_label', 'Your verification code')}
        </p>
        <p className="mt-1 font-mono text-2xl font-bold" dir="ltr">
          {verificationCode}
        </p>
      </div>
      <p>
        {t(
          'reseller.apply.received_send',
          "Send this code to DavinTrade's official business account from any chat app you registered: LINE, Zalo, WhatsApp, Telegram or Messenger."
        )}
      </p>
      <p>
        {t(
          'reseller.apply.received_call',
          'We may ask you for a short voice or video call of 1 to 2 minutes to confirm your identity.'
        )}
      </p>
    </Shell>
  );
}
