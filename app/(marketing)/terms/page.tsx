import Link from 'next/link';
import { Scale, AlertTriangle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import { fillPlanTerms, planTermsFrom } from '@/lib/billing/plan-terms-text';
import { seedPublicConfig } from '@/lib/billing/public-config';
import { getServerTranslator } from '@/lib/i18n/server-translator';
import { isThTransferEnabled } from '@/lib/trial/th-transfer-flag';
import { BusinessContact } from '@/components/legal/business-contact';
import { legalEntityLine } from '@/lib/legal/entity';

export default async function TermsPage() {
  const t = await getServerTranslator();
  const planTerms = planTermsFrom(await seedPublicConfig());

  return (
    <div className="bg-slate-50 text-slate-900 dark:bg-[#050609] dark:text-slate-100">
      <div className="container mx-auto max-w-4xl px-4 py-16 md:px-6">
        <div className="space-y-8">
          <div className="space-y-3">
            <Badge className="border-amber-500/40 bg-amber-500/15 px-3 py-1 font-mono text-xs text-amber-700 dark:text-amber-400">
              {t('Service Agreement')}
            </Badge>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 md:text-4xl">
              {t('Terms of Service')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {t('Last Revised: December 2026')}
            </p>
          </div>

          <Card className="border-slate-200 bg-white shadow-md dark:border-slate-800/80 dark:bg-[#090b14]/80 dark:backdrop-blur-xl">
            <CardContent className="flex items-start gap-4 p-6">
              <Scale className="mt-0.5 h-6 w-6 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-200">
                  {t('Acceptance of Terms')}
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {t(
                    'By accessing or using DavinTrade AI, you agree to be bound by these Terms of Service. If you disagree with any part of the terms, you may not access our quantitative analytics service.'
                  )}
                </p>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6 border-t border-slate-200 pt-6 text-sm leading-relaxed text-slate-700 dark:border-slate-800/80 dark:text-slate-300">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                1. {t('Description of Service')}
              </h2>
              <p>
                {t(
                  'terms.operator',
                  'DavinTrade AI is a quantitative analytics service for XAUUSD gold price reference data, operated by:'
                )}{' '}
                <strong>{legalEntityLine(t)}</strong>
              </p>
              <p>{t('DavinTrade AI provides:')}</p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600 dark:text-slate-400 md:text-sm">
                <li>
                  {t('Real-time XAUUSD price charts with fractal analysis')}
                </li>
                <li>{t('Custom price alerts (PRO)')}</li>
                <li>
                  {t('Multi-timeframe visualization and drawing tools (PRO)')}
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                2. {t('User Accounts')}
              </h2>
              <p>
                {t(
                  'terms.adults_only',
                  'You must be at least 18 years old to create an account or to redeem an activation code.'
                )}
              </p>
              <p>
                {t(
                  'When you create an account with us, you must provide accurate and complete information. You are responsible for maintaining the security of your account credentials, all activities that occur under your account, and notifying us immediately of any unauthorized access.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                3. {t('Software License & Acceptable Use')}
              </h2>
              <p>
                {t(
                  'DavinTrade AI grants you a personal, non-exclusive, non-transferable license to use our web workspace and quantitative analytics service. You agree not to reverse-engineer, redistribute, scrape, or resell model-based analyses, proprietary indicators, or conversational models without express written consent.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                4. {t('Subscription Fees & Billing Cycles')}
              </h2>
              <p>
                {isPricingV2Enabled()
                  ? t(
                      'PRO subscriptions are billed in advance on a recurring basis, every four months or every year depending on the plan you choose. You may cancel at any time through /settings/billing prior to the renewal date. All payments are processed securely by our payment partner, Stripe.'
                    )
                  : t(
                      'PRO subscriptions are billed in advance on a recurring monthly or annual basis. You may cancel at any time through /settings/billing prior to the renewal date. All payments are processed securely by our payment partner, Stripe.'
                    )}
              </p>
              {isThTransferEnabled() && (
                <>
                  <p>
                    {t(
                      'Customers in Thailand may instead pay by bank transfer or PromptPay. This is an exception to the paragraph above: it is a one-time prepayment for four months or one year, it does not renew automatically, and it is not processed by Stripe. PRO access is granted after we have checked your payment slip.'
                    )}
                  </p>
                  <p>
                    {fillPlanTerms(
                      t(
                        'Eligible customers in Thailand may start a 7-day free PRO trial without a payment card after verifying a LINE account. If you do not pay before the trial ends, your account returns to the FREE plan and nothing is charged.'
                      ),
                      planTerms
                    )}
                  </p>
                </>
              )}
              <p>
                {t(
                  'terms.one_free_period',
                  'One free PRO period (trial or sample) is available per person, across all accounts. We may end an additional free period; the account then continues on the Free plan. Accounts opened to obtain further free periods may be suspended.'
                )}
              </p>
              <h3
                id="refunds"
                className="scroll-mt-24 pt-2 text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                {t('legal.refunds_title', 'Refunds and Cancellation')}
              </h3>
              <p>
                {fillPlanTerms(
                  t(
                    'terms.refunds_trial',
                    'New PRO subscribers can try PRO free for {trialDays} days before paying. Cancel before the trial ends and you are not charged.'
                  ),
                  planTerms
                )}
              </p>
              <p>
                {t(
                  'terms.refunds_no_refund',
                  'Payments are not refunded, including for the unused part of a billing period, except where the law requires it.'
                )}
              </p>
              <p>
                {t(
                  'terms.refunds_cancel',
                  'You can cancel renewal at any time in Settings → Billing. PRO stays on until the end of the period you have paid for.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                5. {t('Financial Disclaimer')}
              </h2>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
                <p className="mb-1 text-xs font-bold text-amber-800 dark:text-amber-200">
                  {t('Important Notice:')}
                </p>
                <p className="text-xs text-slate-700 dark:text-amber-100/80">
                  {t(
                    'DavinTrade AI provides information and analysis only and does NOT constitute investment or financial advice. Gold prices are volatile, and decisions based on them can result in losses. See our full'
                  )}{' '}
                  <Link
                    href="/disclaimer"
                    className="underline hover:text-amber-600 dark:hover:text-amber-200"
                  >
                    {t('Financial Risk Disclaimer')}
                  </Link>{' '}
                  {t('for details.')}
                </p>
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                6. {t('Intellectual Property')}
              </h2>
              <p>
                {t(
                  'The Service and its original content, features, and functionality are owned by DavinTrade AI and are protected by international copyright, trademark, and other intellectual property laws. You may not copy, modify, distribute, or reverse engineer any part of the Service without our prior written consent.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                7. {t('Limitation of Liability')}
              </h2>
              <p>
                {t(
                  'To the maximum extent permitted by law, DavinTrade AI, its officers, affiliates, and licensors shall not be liable for any direct, indirect, incidental, or consequential trading losses or damages resulting from market volatility, system downtime, or analytical interpretations.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                8. {t('Termination')}
              </h2>
              <p>
                {t(
                  'We may suspend or terminate your access to the Service at any time, with or without cause, with or without notice. You may cancel your account at any time from /settings/account. All provisions of these Terms which by their nature should survive termination shall survive, including ownership provisions, warranty disclaimers, and limitations of liability.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                9. {t('Governing Law')}
              </h2>
              <p>
                {t(
                  'These Terms shall be governed by and construed in accordance with applicable law, without regard to its conflict of law provisions. Any disputes arising from these Terms or the Service will be resolved through good-faith negotiation in the first instance.'
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                10. {t('Contact Information')}
              </h2>
              <p>
                {t(
                  'If you have any questions about these Terms, please contact us at:'
                )}{' '}
                <a
                  href="mailto:legal@davintrade.app"
                  className="text-amber-600 underline hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
                >
                  legal@davintrade.app
                </a>
              </p>
              <BusinessContact />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
