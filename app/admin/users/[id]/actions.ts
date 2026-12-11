'use server';

import { revalidatePath } from 'next/cache';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

const EXCLUSIONS = ['staff', 'tester', 'duplicate'];

/**
 * Leaves an account out of the ad-test counts, or puts it back (WP-B6,
 * decision D17). Only an account with a trial record can be marked: making one
 * here would use up the account's trial.
 */
export async function setAdTestExclusion(
  userId: string,
  formData: FormData
): Promise<void> {
  await requireAdmin();
  const value = String(formData.get('excluded') ?? '');
  if (value !== '' && !EXCLUSIONS.includes(value)) return;

  await prisma.trialGrant.updateMany({
    where: { userId },
    data: { excluded: value === '' ? null : value },
  });
  revalidatePath(`/admin/users/${userId}`);
}
