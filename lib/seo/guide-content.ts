/**
 * The questions a first-time visitor asks, with their answers: one source for
 * the guide page (translated), its structured data and llms.txt (English).
 *
 * Every claim here must be something the product does today. Prices and limits
 * come in as facts read from SystemConfig; none is written here. Keys are
 * literals so the translation coverage test finds them.
 *
 * @module lib/seo/guide-content
 */

import type { Translate } from '@/lib/i18n/translate';

export interface GuidePlan {
  id: 'monthly' | 'four_month' | 'yearly';
  /** Already formatted for the reader */
  price: string;
}

export interface GuideFacts {
  /** `null` when the figure could not be read: the sentence drops it */
  maxAlerts: number | null;
  plans: GuidePlan[];
  /** The Thai no-card trial's length, or `null` while it is off */
  thaiTrialDays: number | null;
  /** False once the AI analyst is on for everybody */
  aiAnalystPending: boolean;
}

export interface GuideLink {
  href: string;
  label: string;
}

export interface GuideItem {
  text: string;
  link?: GuideLink;
}

export interface GuideSection {
  id: string;
  question: string;
  answer?: string;
  items?: GuideItem[];
}

export interface Guide {
  title: string;
  intro: string;
  sections: GuideSection[];
}

function priceItems(t: Translate, facts: GuideFacts): GuideItem[] {
  const template = {
    monthly: t('guide.price_monthly', 'PRO Monthly: {price} per month'),
    four_month: t(
      'guide.price_four_month',
      'PRO 4-Month: {price} every 4 months'
    ),
    yearly: t('guide.price_yearly', 'PRO Annual: {price} per year'),
  };

  return [
    {
      text: t(
        'guide.price_free',
        'FREE: live XAUUSD M5 and M15 charts with no time limit'
      ),
    },
    ...facts.plans.map((plan) => ({
      text: template[plan.id].replace('{price}', plan.price),
    })),
    {
      text: t(
        'guide.price_note',
        'Paid plans are charged in US dollars and exclude taxes. The pricing page has the current figures.'
      ),
      link: { href: '/pricing', label: t('View Pricing') },
    },
  ];
}

export function buildGuide(t: Translate, facts: GuideFacts): Guide {
  const sections: GuideSection[] = [
    {
      id: 'what',
      question: t(
        'guide.what_q',
        'What is DavinTrade and what makes it stand out?'
      ),
      answer: t(
        'guide.what_a',
        'DavinTrade is web-based analytics software (SaaS) for XAUUSD, the price of gold in US dollars. It analyses price data with mathematical models on the 5-minute (M5) and 15-minute (M15) timeframes.'
      ),
      items: [
        { text: t('guide.what_1', 'One asset studied in depth: XAUUSD only') },
        {
          text: t(
            'guide.what_2',
            'Fractal markers and channel models drawn on live charts'
          ),
        },
        {
          text: t(
            'guide.what_3',
            'PRO can show the M5 channel on the M15 chart to compare both timeframes'
          ),
        },
        {
          text: t(
            'guide.what_4',
            'Clear limits: it places no orders, holds no funds and gives no buy or sell signals'
          ),
        },
      ],
    },
    {
      id: 'who',
      question: t('guide.who_q', 'Who is DavinTrade for?'),
      answer: t(
        'positioning.audience',
        'Built for gold businesses, financial institutions, news media, analysts, and institutional and individual gold investors.'
      ),
      items: [
        {
          text: t(
            'guide.who_fits',
            'It suits people who study the gold price and make their own decisions'
          ),
        },
        {
          text: t(
            'guide.who_not',
            'It is not for people looking for trading signals, automated trading or investment advice'
          ),
        },
      ],
    },
    {
      id: 'features',
      question: t('guide.features_q', 'What are the main features?'),
      items: [
        {
          text: t(
            'guide.feature_charts',
            'Live XAUUSD M5 and M15 charts with indicators (FREE)'
          ),
        },
        {
          text: t(
            'guide.feature_overlay',
            'Multi-timeframe channel overlay (PRO)'
          ),
        },
        {
          text:
            facts.maxAlerts === null
              ? t(
                  'guide.feature_alerts',
                  'Price and line alerts checked by the server, with in-app notifications (PRO)'
                )
              : t(
                  'guide.feature_alerts_count',
                  'Up to {count} price and line alerts checked by the server, with in-app notifications (PRO)'
                ).replace('{count}', String(facts.maxAlerts)),
        },
        {
          text: t(
            'guide.feature_calendar',
            'Economic calendar for events that can move the gold price'
          ),
          link: {
            href: '/econ-news',
            label: t('Economic Calendar & News'),
          },
        },
        {
          text: t(
            'guide.feature_world',
            'World Gold Market: indicative gold prices in local units and currencies'
          ),
          link: {
            href: '/worldgoldmarket',
            label: t('worldGold.nav', 'WorldGold'),
          },
        },
        {
          text: t(
            'guide.feature_languages',
            'Available in many languages, including English and Thai'
          ),
        },
      ],
    },
    {
      id: 'why',
      question: t('guide.why_q', 'Why use DavinTrade?'),
      answer: t(
        'guide.why_a',
        'The gold price can move sharply. DavinTrade keeps the chart, the mathematical models and your alerts in one place, so you can study the market in a consistent way.'
      ),
      items: [
        {
          text: t(
            'guide.why_1',
            'You can start free and see the live charts before paying'
          ),
        },
        {
          text: t(
            'guide.why_2',
            'Every decision stays yours: DavinTrade gives information and analysis only and promises no profit'
          ),
        },
      ],
    },
    {
      id: 'start',
      question: t('guide.start_q', 'How do I get started?'),
      items: [
        {
          text: t(
            'guide.start_preview',
            'Try the 5-minute preview of the PRO workspace without an account'
          ),
          link: {
            href: '/terminal-ads',
            label: t('landing.hero.preview_cta', 'Try the 5-minute preview'),
          },
        },
        {
          text: t(
            'guide.start_register',
            'Create a free account with email, Google or X'
          ),
          link: {
            href: '/register',
            label: t('Create Account'),
          },
        },
        {
          text: t(
            'guide.start_free',
            'Open the free workspace to use the live M5 and M15 charts'
          ),
          link: {
            href: '/free',
            label: t('Try Free Terminal'),
          },
        },
        {
          text: t(
            'guide.start_upgrade',
            'Upgrade to PRO when you want alerts and the multi-timeframe overlay'
          ),
          link: {
            href: '/pricing',
            label: t('View Pricing'),
          },
        },
        ...(facts.thaiTrialDays === null
          ? []
          : [
              {
                text: t(
                  'guide.start_trial',
                  'Eligible customers in Thailand can start a {days}-day free PRO trial without a payment card after verifying a LINE account'
                ).replace('{days}', String(facts.thaiTrialDays)),
                link: {
                  href: '/terms',
                  label: t('Terms of Service'),
                },
              },
            ]),
      ],
    },
    {
      id: 'price',
      question: t('guide.price_q', 'How much does it cost?'),
      items: priceItems(t, facts),
    },
    {
      id: 'advice',
      question: t(
        'guide.advice_q',
        'Does DavinTrade give trading signals or investment advice?'
      ),
      answer: t(
        'guide.advice_a',
        'No. It places no orders, connects to no brokerage account and holds no client funds. It gives no buy or sell signals and no pinpoint stop-loss prices, and it is not investment advice.'
      ),
    },
  ];

  if (facts.aiAnalystPending) {
    sections.push({
      id: 'ai',
      question: t('guide.ai_q', 'Can I chat with an AI analyst?'),
      answer: t(
        'guide.ai_a',
        'Not yet. Conversational AI is part of the planned service, and the live AI Analyst is not available yet.'
      ),
    });
  }

  return {
    title: t('guide.title', 'What is DavinTrade?'),
    intro: t(
      'guide.intro',
      'Short answers for first-time visitors about DavinTrade, the XAUUSD gold price analytics software at davintrade.app.'
    ),
    sections,
  };
}
