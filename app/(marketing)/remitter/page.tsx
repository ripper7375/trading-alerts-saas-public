import type { Metadata } from 'next';

import { RemitterLanding } from '@/components/remitter/remitter-landing';
import { localizedMetadata } from '@/lib/i18n/server-metadata';
import { getServerLocaleTools } from '@/lib/i18n/server-translator';

export async function generateMetadata(): Promise<Metadata> {
  return localizedMetadata(
    {
      key: 'remitter.landing.meta_title',
      fallback: 'Remittance Agent Program',
    },
    {
      key: 'remitter.landing.meta_description',
      fallback:
        'Receive local currency payments for DavinTrade Pro and remit them in USD as an authorized remittance agent.',
    }
  );
}

export const dynamic = 'force-dynamic';

/**
 * `/remitter` -- public landing page introducing the remittance agent program.
 * Detailed qualifications and requirements will live on a dedicated
 * account-opening page; until it ships, the bottom CTA stays a placeholder
 * button without navigation.
 */
export default async function RemitterProgramPage(): Promise<React.ReactElement> {
  const { t, language } = await getServerLocaleTools();
  const formatStep = (n: number): string =>
    new Intl.NumberFormat(language).format(n);

  return (
    <RemitterLanding
      stepNumbers={[
        formatStep(1),
        formatStep(2),
        formatStep(3),
        formatStep(4),
        formatStep(5),
        formatStep(6),
      ]}
      text={{
        heroTitle: t('remitter.landing.hero_title'),
        feeRange: t('remitter.landing.fee_range'),
        heroImageAlt: t('remitter.landing.hero_image_alt'),
        howTitle: t('remitter.landing.how_title'),
        steps: [
          t('remitter.landing.step1'),
          t('remitter.landing.step2'),
          t('remitter.landing.step3'),
          t('remitter.landing.step4'),
          t('remitter.landing.step5'),
          t('remitter.landing.step6'),
        ],
        countriesTitle: t('remitter.landing.countries_title'),
        countriesImageAlt: t('remitter.landing.countries_image_alt'),
        ctaText: t('remitter.landing.cta_text'),
        ctaButton: t('remitter.landing.cta_button'),
      }}
    />
  );
}
