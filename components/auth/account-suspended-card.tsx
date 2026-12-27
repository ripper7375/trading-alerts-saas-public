'use client';

import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import {
  ACCOUNT_APPEAL_HREF,
  SUSPENDED_SEEN_KEY,
} from '@/lib/auth/account-suspended';
import { useLocale } from '@/lib/context/locale-context';

const SUPPORT_EMAIL = 'support@davintrade.app';

export function AccountSuspendedCard(): React.JSX.Element {
  const { t } = useLocale();

  useEffect(() => {
    try {
      sessionStorage.setItem(SUSPENDED_SEEN_KEY, '1');
    } catch {
      // Storage refused: sign-in may bounce back here once more, nothing worse.
    }
  }, []);

  return (
    <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xl backdrop-blur-xl dark:border-slate-800/80 dark:bg-[#0b0e17]">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400">
        <ShieldAlert className="h-7 w-7" />
      </div>

      <div className="space-y-2">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          {t('auth.suspended.title', 'Account Suspended')}
        </h1>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {t(
            'auth.suspended.body',
            'Your account has been suspended. Please contact the administrator.'
          )}
        </p>
      </div>

      <Button asChild className="w-full" size="lg">
        <a href={ACCOUNT_APPEAL_HREF}>
          {t('auth.suspended.appeal', 'Appeal this decision')}
        </a>
      </Button>

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-[#06080e]">
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {t('settings.help.contact_support', 'Contact Support')}
        </p>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          dir="ltr"
          className="mt-1 inline-block text-sm font-semibold text-amber-600 hover:underline dark:text-amber-400"
        >
          {SUPPORT_EMAIL}
        </a>
      </div>

      <Button asChild variant="outline" className="w-full" size="lg">
        <Link href="/login">{t('Return to Sign In')}</Link>
      </Button>
    </div>
  );
}
