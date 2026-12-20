import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { ApplyForm } from '@/components/reseller/apply/apply-form';
import {
  ApplyNotice,
  ApplyReceived,
  type ApplyNoticeReason,
} from '@/components/reseller/apply/apply-status';
import { AuthError } from '@/lib/auth/errors';
import { AdminApiError } from '@/lib/reseller/admin-api';
import {
  getApplicantState,
  requireApplicant,
  type Applicant,
} from '@/lib/reseller/application-ops';

// A private form: never indexed, never cached, rendered per request.
export const metadata: Metadata = {
  title: 'DavinTrade',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

const REFUSALS: Record<string, ApplyNoticeReason> = {
  EMAIL_NOT_VERIFIED: 'email',
  RESELLER_PROGRAM_DISABLED: 'disabled',
  ACCOUNT_DEACTIVATED: 'deactivated',
};

/**
 * `/reseller/apply` -- the reseller application (Milestone 6c). The server applies the same gate as
 * `POST /api/reseller/apply`: signed in, program on, account active, e-mail verified.
 */
export default async function ResellerApplyPage(): Promise<React.ReactElement> {
  let applicant: Applicant;
  try {
    applicant = await requireApplicant();
  } catch (error) {
    if (error instanceof AuthError && error.statusCode === 401) {
      redirect('/login?callbackUrl=/reseller/apply');
    }
    const reason =
      error instanceof AdminApiError ? REFUSALS[error.code] : undefined;
    if (reason) return <ApplyNotice reason={reason} />;
    throw error;
  }

  const state = await getApplicantState(applicant.userId);
  if (state.kind === 'reseller') redirect('/reseller/dashboard');
  if (state.kind === 'approved') return <ApplyNotice reason="approved" />;
  if (state.kind === 'open') {
    return <ApplyReceived verificationCode={state.verificationCode} />;
  }
  return <ApplyForm email={applicant.email} />;
}
