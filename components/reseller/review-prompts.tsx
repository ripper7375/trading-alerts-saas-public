'use client';

/**
 * "How was your reseller? Rate them" on `/redeem` and the plan pages. Shows nothing when there is
 * nobody to rate, or while reviews are off.
 *
 * @module components/reseller/review-prompts
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { useLocale } from '@/lib/context/locale-context';

export function ReviewPrompts(): React.ReactElement | null {
  const { t } = useLocale();
  const [handles, setHandles] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch('/api/reseller/reviews/mine', {
          cache: 'no-store',
        });
        if (!response.ok) return;
        const body = (await response.json()) as {
          prompts?: Array<{ partnerHandle: string }>;
        };
        if (alive && Array.isArray(body.prompts)) {
          setHandles(body.prompts.map((p) => p.partnerHandle));
        }
      } catch {
        // nothing to show
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (handles.length === 0) return null;
  return (
    <ul className="mx-auto w-full max-w-xl space-y-3 px-4 py-4">
      {handles.map((handle) => (
        <li
          key={handle}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm"
        >
          <span>
            {t(
              'reseller.reviews.prompt',
              'How was your reseller @{handle}? Rate them to help other buyers.'
            ).replace('{handle}', handle)}
          </span>
          <Link
            href={`/reseller/directory/${handle}`}
            className="font-medium text-primary underline"
          >
            {t('reseller.reviews.rate', 'Rate')}
          </Link>
        </li>
      ))}
    </ul>
  );
}
