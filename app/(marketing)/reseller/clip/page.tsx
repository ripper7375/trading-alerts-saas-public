import type { Metadata } from 'next';
import Link from 'next/link';

import { ClipPlayer } from '@/components/reseller/clip-player';
import { localizedMetadata } from '@/lib/i18n/server-metadata';
import { getServerLocaleTools } from '@/lib/i18n/server-translator';
import { availableClips } from '@/lib/reseller/example-clips';

export async function generateMetadata(): Promise<Metadata> {
  return localizedMetadata(
    {
      key: 'reseller.clip.meta_title',
      fallback: 'Example video clips',
    },
    {
      key: 'reseller.clip.meta_description',
      fallback:
        'Watch an example of the short vertical videos DavinTrade resellers make.',
    }
  );
}

export const dynamic = 'force-dynamic';

/** `/reseller/clip` -- public: what a reseller video looks like, before anyone applies. */
export default async function ResellerClipPage(): Promise<React.ReactElement> {
  const { t, language } = await getServerLocaleTools();
  const clips = availableClips();

  return (
    <div className="bg-background text-foreground">
      <div className="container mx-auto max-w-3xl space-y-8 px-4 py-12 text-center md:px-6">
        <header className="space-y-3">
          <h1 className="text-balance text-3xl font-bold sm:text-4xl">
            {t('reseller.clip.title')}
          </h1>
          <p className="mx-auto max-w-xl leading-relaxed text-muted-foreground">
            {t('reseller.clip.intro')}
          </p>
        </header>

        {clips.length > 0 ? (
          <ClipPlayer
            clips={clips}
            language={language}
            title={t('reseller.clip.title')}
            languageLabel={t('reseller.clip.language_label')}
          />
        ) : (
          <p role="status" className="font-semibold">
            {t('reseller.clip.coming_soon')}
          </p>
        )}

        <p className="text-sm">
          <Link
            href="/reseller"
            prefetch={false}
            className="font-semibold text-amber-700 underline underline-offset-4 dark:text-amber-400"
          >
            {t('reseller.clip.back')}
          </Link>
        </p>
      </div>
    </div>
  );
}
