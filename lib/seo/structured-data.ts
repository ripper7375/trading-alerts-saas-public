/**
 * schema.org JSON-LD for the guide page: who publishes the software, what it is
 * and the questions the page answers.
 *
 * @module lib/seo/structured-data
 */

import { LEGAL_NAME } from '@/lib/legal/entity';
import type { Guide, GuideSection } from './guide-content';
import { GUIDE_PATH, SITE_URL, absoluteUrl } from './site';

const answerText = (section: GuideSection): string =>
  [section.answer, ...(section.items ?? []).map((item) => item.text)]
    .filter((part): part is string => Boolean(part))
    .map((part) => (/[.!?。]$/.test(part) ? part : `${part}.`))
    .join(' ');

export function guideStructuredData(
  guide: Guide,
  language: string
): Record<string, unknown> {
  const organizationId = `${SITE_URL}/#organization`;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': organizationId,
        name: 'DavinTrade',
        legalName: LEGAL_NAME,
        url: absoluteUrl('/'),
        logo: absoluteUrl('/icons/icon-192x192.png'),
        email: 'support@davintrade.app',
      },
      {
        '@type': 'SoftwareApplication',
        name: 'DavinTrade',
        url: absoluteUrl('/'),
        applicationCategory: 'FinanceApplication',
        operatingSystem: 'Web',
        description: guide.sections.find((s) => s.id === 'what')?.answer,
        publisher: { '@id': organizationId },
      },
      {
        '@type': 'FAQPage',
        '@id': `${absoluteUrl(GUIDE_PATH)}#faq`,
        inLanguage: language,
        mainEntity: guide.sections.map((section) => ({
          '@type': 'Question',
          name: section.question,
          acceptedAnswer: { '@type': 'Answer', text: answerText(section) },
        })),
      },
    ],
  };
}

/** Safe inside a <script> element: nothing in the data can close it. */
export const serializeJsonLd = (data: unknown): string =>
  JSON.stringify(data).replace(/</g, '\\u003c');
