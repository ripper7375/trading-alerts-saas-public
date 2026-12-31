import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';

import { getServerLocaleTools } from '@/lib/i18n/server-translator';
import { buildGuide } from '@/lib/seo/guide-content';
import { getGuideFacts } from '@/lib/seo/guide-facts';
import { GUIDE_PATH, absoluteUrl } from '@/lib/seo/site';
import {
  guideStructuredData,
  serializeJsonLd,
} from '@/lib/seo/structured-data';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerLocaleTools();
  const title = t('guide.title', 'What is DavinTrade?');
  const description = t(
    'guide.meta_description',
    'What DavinTrade is, who it is for, its main features, why use it and how to start: XAUUSD gold price charts, models and price alerts.'
  );
  const url = absoluteUrl(GUIDE_PATH);

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', title, description, url },
  };
}

export default async function WhatIsDavinTradePage() {
  const { t, language } = await getServerLocaleTools();
  const guide = buildGuide(t, await getGuideFacts(language));
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    <div className="bg-slate-50 text-slate-900 dark:bg-[#050609] dark:text-slate-100">
      <script
        type="application/ld+json"
        nonce={nonce}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(guideStructuredData(guide, language)),
        }}
      />
      <article className="container mx-auto max-w-3xl px-4 py-16 md:px-6">
        <header className="space-y-4 text-center">
          <h1 className="text-3xl font-extrabold tracking-tight md:text-5xl">
            {guide.title}
          </h1>
          <p className="text-base leading-relaxed text-slate-600 dark:text-slate-400">
            {guide.intro}
          </p>
        </header>

        <div className="mt-12 space-y-10">
          {guide.sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              aria-labelledby={`${section.id}-question`}
              className="space-y-4 border-t border-slate-200 pt-8 dark:border-slate-800"
            >
              <h2
                id={`${section.id}-question`}
                className="text-xl font-bold md:text-2xl"
              >
                {section.question}
              </h2>
              {section.answer && (
                <p className="leading-relaxed text-slate-700 dark:text-slate-300">
                  {section.answer}
                </p>
              )}
              {section.items && (
                <ul className="list-disc space-y-2 ps-5 leading-relaxed text-slate-700 dark:text-slate-300">
                  {section.items.map((item) => (
                    <li key={item.text}>
                      {item.text}
                      {item.link && (
                        <>
                          {' '}
                          <Link
                            href={item.link.href}
                            prefetch={false}
                            className="font-semibold text-amber-700 underline underline-offset-4 dark:text-amber-400"
                          >
                            {item.link.label}
                          </Link>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}
