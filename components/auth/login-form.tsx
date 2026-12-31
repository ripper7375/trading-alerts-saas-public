'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  Eye,
  EyeOff,
  Loader2,
  Check,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { signIn, getSession } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ACCOUNT_DEACTIVATED_CODE } from '@/lib/account/deletion';
import {
  ACCOUNT_BANNED_CODE,
  ACCOUNT_SUSPENDED_PATH,
} from '@/lib/auth/account-suspended';
import { isAuthBridgeEnabled } from '@/lib/auth/auth-bridge-flag';
import { navigateAfterLogin } from '@/lib/auth/post-login-navigation';
import {
  callbackUrlFromLocation,
  DEFAULT_POST_LOGIN_PATH,
} from '@/lib/auth/safe-callback-url';
import {
  SIGNUP_BLOCKED_CODE,
  SIGNUP_REFERENCE_PARAM,
  signupBlockedMessage,
  signupReference,
} from '@/lib/auth/signup-blocked';
import { useLocale } from '@/lib/context/locale-context';

import SocialAuthButtons from './social-auth-buttons';
import { TURNSTILE_FAILED_CODE, useTurnstile } from './turnstile-widget';

// Validation schema
const loginSchema = z.object({
  email: z.string().min(1, 'Email is required').email('Invalid email format'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  rememberMe: z.boolean().optional(),
});

type LoginFormData = z.infer<typeof loginSchema>;

// NextAuth's `?error=` codes for an OAuth sign-in that failed on the server or at the provider.
const OAUTH_SERVER_ERROR_CODES = new Set([
  'Callback',
  'OAuthCallback',
  'OAuthSignin',
  'OAuthCreateAccount',
]);

// WS-21: the cookie the server leaves when it refuses a session that ended (a device that was signed
// out, an admin session that ran out). Most such browsers reach /login through redirects that
// cannot add a query, so the page also accepts ?reason=session_ended. The literal is the one in
// lib/security/sign-in-alerts.ts (a client component cannot import that server module).
const SESSION_ENDED_COOKIE = 'dt-session-ended';
const SESSION_ENDED_REASON = 'session_ended';

type ErrorType =
  | 'invalid'
  | 'deactivated'
  | 'server'
  | 'unverified'
  | '2fa_required'
  | 'turnstile'
  | 'signup_blocked'
  | null;

export default function LoginForm(): React.JSX.Element {
  const router = useRouter();
  const { t } = useLocale();
  const turnstile = useTurnstile();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<ErrorType>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [currentEmail, setCurrentEmail] = useState('');
  const [sessionEnded, setSessionEnded] = useState(false);
  const [blockedRef, setBlockedRef] = useState('');

  // An OAuth sign-in for a deactivated account comes back as /login?error=ACCOUNT_DEACTIVATED
  // (the `signIn` callback of lib/auth/auth-options.ts). An X or LinkedIn sign-in whose e-mail
  // address already belongs to another account comes back as /login?error=OAuthAccountNotLinked
  // (NextAuth does not link by e-mail for them, CODE-05): it gets the generic sign-in error, which
  // does not say that the address is registered. A failed OAuth round trip (see
  // OAUTH_SERVER_ERROR_CODES) gets the server error. Read after mount, not in the initial state,
  // so the server and the first client render agree.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    if (code === ACCOUNT_DEACTIVATED_CODE) setError('deactivated');
    else if (code === 'OAuthAccountNotLinked') setError('invalid');
    else if (code && OAUTH_SERVER_ERROR_CODES.has(code)) setError('server');
    else if (code === SIGNUP_BLOCKED_CODE) {
      // UB-5b: a refused social sign-up. The reference comes from the address bar.
      const ref = signupReference(
        new URLSearchParams(window.location.search).get(SIGNUP_REFERENCE_PARAM)
      );
      if (ref) setBlockedRef(ref);
      setError(ref ? 'signup_blocked' : 'server');
    }

    // WS-21: one neutral notice after a session ended, shown once. The cookie is deleted and the
    // reason dropped from the address, so a reload or a second visit shows nothing.
    const params = new URLSearchParams(window.location.search);
    const cookieSet = document.cookie
      .split('; ')
      .includes(`${SESSION_ENDED_COOKIE}=1`);
    const queryReason = params.get('reason') === SESSION_ENDED_REASON;
    if (cookieSet || queryReason) {
      setSessionEnded(true);
      if (cookieSet) {
        document.cookie = `${SESSION_ENDED_COOKIE}=; Max-Age=0; path=/`;
      }
      if (params.has('reason')) {
        params.delete('reason');
        const rest = params.toString();
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`
        );
      }
    }
  }, []);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isValid, touchedFields },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    mode: 'onChange',
  });

  const handleAutofill = (
    presetEmail: string,
    presetPassword: string
  ): void => {
    setValue('email', presetEmail, { shouldValidate: true, shouldTouch: true });
    setValue('password', presetPassword, {
      shouldValidate: true,
      shouldTouch: true,
    });
    setError(null);
  };

  const onSubmit = async (data: LoginFormData): Promise<void> => {
    setIsSubmitting(true);
    setError(null);
    setSessionEnded(false);
    setCurrentEmail(data.email);

    // CODE-15: the Cloudflare token for this attempt, when the challenge is on. It works once,
    // so a fresh widget is started whatever the outcome (see `finally`).
    const turnstileToken = turnstile.token;

    // Where to land after sign-in: the page's ?callbackUrl= when it is a safe
    // same-site path (lib/auth/safe-callback-url.ts rejects everything else),
    // otherwise the workbench (/terminal for PRO, which sends FREE on to
    // /free). Carried through the 2FA step too, but
    // only when present, so the plain /verify-2fa?token= URL is unchanged.
    const destination = callbackUrlFromLocation();
    const twoFactorUrl = (token: string): string =>
      `/verify-2fa?token=${encodeURIComponent(token)}` +
      (destination === DEFAULT_POST_LOGIN_PATH
        ? ''
        : `&callbackUrl=${encodeURIComponent(destination)}`);

    try {
      if (isAuthBridgeEnabled()) {
        const response = await fetch('/api/auth/token-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: data.email,
            password: data.password,
            ...(turnstileToken ? { turnstileToken } : {}),
          }),
        });
        const body = await response.json();

        if (response.ok) {
          if ('twoFactorRequired' in body && body.twoFactorRequired) {
            router.push(twoFactorUrl(body.token));
            return;
          }
          await getSession();
          setIsSuccess(true);
          // Full page load, not router.push: the in-tab SessionProvider only
          // picks up the new session on a fresh load. See
          // lib/auth/post-login-navigation.ts.
          setTimeout(() => {
            navigateAfterLogin(destination);
          }, 1500);
          return;
        }

        // The server answers this only to a right password (lib/auth/account-suspended.ts).
        if (body?.error === ACCOUNT_BANNED_CODE) {
          router.push(ACCOUNT_SUSPENDED_PATH);
          return;
        }

        if (body?.error === 'EMAIL_NOT_VERIFIED') {
          setError('unverified');
        } else if (body?.error === ACCOUNT_DEACTIVATED_CODE) {
          setError('deactivated');
        } else if (body?.error === TURNSTILE_FAILED_CODE) {
          setError('turnstile');
        } else {
          setError('invalid');
        }
        return;
      }

      // Default NextAuth flow
      const result = await signIn('credentials', {
        email: data.email,
        password: data.password,
        ...(turnstileToken ? { turnstileToken } : {}),
        redirect: false,
      });

      if (result?.ok) {
        setIsSuccess(true);
        setTimeout(() => {
          navigateAfterLogin(destination);
        }, 1500);
        return;
      }

      if (result?.error) {
        if (result.error.includes('TWO_FACTOR_REQUIRED:')) {
          const token = result.error.replace('TWO_FACTOR_REQUIRED:', '');
          router.push(twoFactorUrl(token));
          return;
        } else if (result.error.includes(ACCOUNT_BANNED_CODE)) {
          router.push(ACCOUNT_SUSPENDED_PATH);
          return;
        } else if (result.error.includes('EMAIL_NOT_VERIFIED')) {
          setError('unverified');
        } else if (result.error.includes(ACCOUNT_DEACTIVATED_CODE)) {
          setError('deactivated');
        } else if (result.error.includes(TURNSTILE_FAILED_CODE)) {
          setError('turnstile');
        } else {
          setError('invalid');
        }
      } else {
        setError('invalid');
      }
    } catch (err) {
      console.error('Login error:', err);
      setError('server');
    } finally {
      setIsSubmitting(false);
      if (turnstile.required) turnstile.reset();
    }
  };

  const getErrorMessage = (): {
    title: string;
    subtitle?: string;
    action?: 'verify' | 'reset';
  } | null => {
    switch (error) {
      case 'invalid':
        return { title: t('Invalid email or password. Please try again.') };
      case 'unverified':
        return {
          title: t('Please verify your email address before signing in.'),
          subtitle: t('Check your inbox for the verification link.'),
          action: 'verify',
        };
      case 'deactivated':
        return {
          title: t(
            'This account has been deactivated or is scheduled for deletion.'
          ),
          subtitle: t(
            'If you asked to delete it by mistake, use the cancellation link in your email within 24 hours or contact support.'
          ),
        };
      case 'server':
        return { title: t('Something went wrong. Please try again later.') };
      case 'signup_blocked':
        return { title: signupBlockedMessage(t, blockedRef) };
      case 'turnstile':
        return {
          title: t(
            'auth.turnstile.failed',
            'Security check failed. Please try again.'
          ),
        };
      default:
        return null;
    }
  };

  const errorConfig = getErrorMessage();

  // Success state
  if (isSuccess) {
    return (
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-2xl backdrop-blur-xl dark:border-slate-800/80 dark:bg-[#0b0e17]">
        <div className="py-6 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {t('Welcome back!')}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('Redirecting to dashboard...')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-8 shadow-2xl backdrop-blur-xl dark:border-slate-800/80 dark:bg-[#0b0e17]">
      <div className="text-center">
        <h1 className="bg-gradient-to-r from-amber-400 via-amber-200 to-amber-500 bg-clip-text text-2xl font-extrabold tracking-tight text-transparent">
          {t('Welcome Back')}
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {t('Sign in to your DavinTrade account')}
        </p>
      </div>

      {/* Session ended notice (WS-21): neutral, announced politely, not an error */}
      {sessionEnded && (
        <div
          role="status"
          className="relative flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs dark:border-amber-500/30 dark:bg-amber-950/40"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="flex-1 font-semibold text-amber-700 dark:text-amber-300">
            {t(
              'auth.login.session_ended',
              'Your session has ended. Please sign in again.'
            )}
          </p>
        </div>
      )}

      {/* Error Alert */}
      {error && errorConfig && (
        <div className="relative flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs dark:border-rose-500/30 dark:bg-rose-950/40">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="flex-1">
            <p className="font-semibold text-rose-700 dark:text-rose-300">
              {errorConfig.title}
            </p>
            {errorConfig.subtitle && (
              <p className="mt-1 text-rose-600 dark:text-rose-400">
                {errorConfig.subtitle}
              </p>
            )}
            {errorConfig.action === 'verify' && currentEmail && (
              <Link
                href={`/verify-email/pending?email=${encodeURIComponent(currentEmail)}`}
                className="mt-1.5 block font-semibold text-amber-600 underline hover:text-amber-700 dark:text-amber-400"
              >
                {t('Resend verification email')}
              </Link>
            )}
            {errorConfig.action === 'reset' && (
              <Link
                href="/forgot-password"
                className="mt-1.5 block font-semibold text-amber-600 underline hover:text-amber-700 dark:text-amber-400"
              >
                {t('Reset password')}
              </Link>
            )}
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-500 hover:opacity-70"
            aria-label={t('Dismiss')}
          >
            ×
          </button>
        </div>
      )}

      {/* Quick Test Accounts Helper (development/test only) */}
      {(() => {
        const nodeEnv =
          (typeof process !== 'undefined' && process.env
            ? (Reflect.get(process.env, 'NODE_ENV') as string | undefined)
            : undefined) ?? process.env.NODE_ENV;
        return nodeEnv === 'development' || nodeEnv === 'test';
      })() && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-[#06080e]">
          <div className="mb-2 flex items-center justify-between font-semibold text-slate-600 dark:text-slate-400">
            <span>⚡ {t('Quick Test Credentials:')}</span>
            <span className="text-[10px] text-amber-600 dark:text-amber-400">
              {t('Click to Autofill')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
            <button
              type="button"
              onClick={() =>
                handleAutofill(
                  'free-test@trading-alerts.test',
                  'TestPassword123!'
                )
              }
              className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-2 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0b0e17] dark:text-slate-300 dark:hover:bg-[#12151f]"
            >
              <span>{t('FREE User')}</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() =>
                handleAutofill(
                  'pro-test@trading-alerts.test',
                  'TestPassword123!'
                )
              }
              className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-amber-600 transition-colors hover:bg-amber-500/20 dark:text-amber-400"
            >
              <span className="font-semibold">{t('PRO User')}</span>
              <CheckCircle2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                handleAutofill(
                  'affiliate-test@trading-alerts.test',
                  'AffiliatePassword123!'
                )
              }
              className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-600 transition-colors hover:bg-emerald-500/20 dark:text-emerald-400"
            >
              <span className="font-semibold">{t('Affiliate (FREE)')}</span>
              <CheckCircle2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                handleAutofill(
                  'affiliate-pro-test@trading-alerts.test',
                  'AffiliatePassword123!'
                )
              }
              className="flex items-center justify-between rounded-lg border border-blue-500/30 bg-blue-500/10 p-2 text-blue-600 transition-colors hover:bg-blue-500/20 dark:text-blue-400"
            >
              <span className="font-semibold">{t('Affiliate (PRO)')}</span>
              <CheckCircle2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {/* Email Field */}
        <div className="space-y-1.5">
          <label
            htmlFor="email"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            {t('Email Address')}
          </label>
          <div className="relative">
            <input
              id="email"
              type="email"
              placeholder="john@example.com"
              {...register('email')}
              className={`dark:border-slate-750 h-10 w-full rounded-xl border bg-white px-3 pr-10 text-xs text-slate-900 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-amber-500 dark:bg-[#06080e] dark:text-slate-100 ${
                errors.email
                  ? 'border-rose-500 focus:ring-rose-500'
                  : touchedFields.email && !errors.email
                    ? 'border-emerald-500 focus:ring-emerald-500'
                    : 'border-slate-200'
              }`}
              aria-describedby={errors.email ? 'email-error' : undefined}
            />
            {touchedFields.email && (
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                {errors.email ? (
                  <AlertCircle className="h-4 w-4 text-rose-600" />
                ) : (
                  <Check className="h-4 w-4 text-emerald-600" />
                )}
              </div>
            )}
          </div>
          {errors.email && (
            <p
              id="email-error"
              className="flex items-center gap-1 text-xs text-rose-600"
            >
              {t(errors.email.message ?? '')}
            </p>
          )}
        </div>

        {/* Password Field */}
        <div className="space-y-1.5">
          <label
            htmlFor="password"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            {t('Password')}
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder={t('Enter your password')}
              {...register('password')}
              className={`dark:border-slate-750 h-10 w-full rounded-xl border bg-white px-3 pr-10 text-xs text-slate-900 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-amber-500 dark:bg-[#06080e] dark:text-slate-100 ${
                errors.password
                  ? 'border-rose-500 focus:ring-rose-500'
                  : touchedFields.password && !errors.password
                    ? 'border-emerald-500 focus:ring-emerald-500'
                    : 'border-slate-200'
              }`}
              aria-describedby={errors.password ? 'password-error' : undefined}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              aria-label={
                showPassword ? t('Hide password') : t('Show password')
              }
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          {errors.password && (
            <p id="password-error" className="text-xs text-rose-600">
              {t(errors.password.message ?? '')}
            </p>
          )}
        </div>

        {/* Remember Me & Forgot Password */}
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <input
              id="rememberMe"
              type="checkbox"
              {...register('rememberMe')}
              className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
            <label
              htmlFor="rememberMe"
              className="cursor-pointer font-normal text-slate-500 dark:text-slate-400"
            >
              {t('Remember me for 30 days')}
            </label>
          </div>
          <Link
            href="/forgot-password"
            className="font-semibold text-amber-600 hover:underline dark:text-amber-400"
          >
            {t('Forgot password?')}
          </Link>
        </div>

        {/* Cloudflare Turnstile (only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set) */}
        {turnstile.widget}

        {/* Submit Button */}
        <button
          type="submit"
          className="h-10 w-full rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-xs font-extrabold text-slate-950 shadow-md shadow-amber-500/20 transition-all hover:from-amber-400 hover:to-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={isSubmitting || !isValid || !turnstile.ready}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              {t('Signing in...')}
            </>
          ) : (
            t('Sign In')
          )}
        </button>
      </form>

      {/* Divider */}
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-slate-200 dark:border-slate-800/80" />
        </div>
        <div className="relative flex justify-center text-[11px]">
          <span className="bg-white px-4 text-slate-400 dark:bg-[#0b0e17] dark:text-slate-500">
            {t('OR')}
          </span>
        </div>
      </div>

      {/* Social Login Buttons */}
      <SocialAuthButtons />

      {/* Footer Links */}
      <div className="border-t border-slate-200 pt-4 text-center text-xs dark:border-slate-800/80">
        <span className="text-slate-500 dark:text-slate-400">
          {t("Don't have an account?")}
        </span>
        <Link
          href="/register"
          className="ml-1 font-semibold text-amber-600 hover:underline dark:text-amber-400"
        >
          {t('Sign up for free →')}
        </Link>
      </div>
    </div>
  );
}
