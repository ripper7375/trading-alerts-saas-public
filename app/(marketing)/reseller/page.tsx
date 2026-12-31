import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, Check } from 'lucide-react';

import { ResellerHero } from '@/components/reseller/reseller-hero';
import { Button } from '@/components/ui/button';
import { localizedMetadata } from '@/lib/i18n/server-metadata';
import { getServerLocaleTools } from '@/lib/i18n/server-translator';
import {
  getResellerSettings,
  isResellerClaimEnabled,
  isResellerProgramEnabled,
} from '@/lib/reseller/config';
import { isResellerAccount } from '@/lib/reseller/membership';
import { getSampleCodeSettings } from '@/lib/sample-code/config';

export async function generateMetadata(): Promise<Metadata> {
  return localizedMetadata(
    {
      key: 'reseller.landing.meta_title',
      fallback: 'Reseller Program',
    },
    {
      key: 'reseller.landing.meta_description',
      fallback:
        'How the DavinTrade reseller program works for content creators: sell PRO codes, keep a margin and receive a View Bonus on approved videos.',
    }
  );
}

export const dynamic = 'force-dynamic';

const SUPPORT_EMAIL = 'support@davintrade.app';

type Party = 'davintrade' | 'you' | 'customer';

/** Grid columns a step covers on wide screens: from the lane it starts in to the lane it reaches. */
const LANES = {
  platform: 'md:col-start-1 md:col-span-2',
  sale: 'md:col-start-2 md:col-span-2',
  all: 'md:col-start-1 md:col-span-3',
};

function fill(text: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce(
    (result, [name, value]) => result.replace(`{${name}}`, String(value)),
    text
  );
}

/** The trial length of a free sample, or null while there are none to speak of. */
async function sampleTrialDays(): Promise<number | null> {
  try {
    const samples = await getSampleCodeSettings();
    return samples.effectiveEnabled ? samples.settings.trialDays.value : null;
  } catch (error) {
    console.error('[reseller-page] sample settings unreadable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * `/reseller` -- the public introduction to the program. A reseller is sent on to
 * `/reseller/dashboard`. No wholesale price, retail price, bonus rate or example payout appears
 * here (Agreement 8.2, workflow risks M-01/M-02): those live in the partner's Schedule A and in
 * SystemConfig. The one exception is the gross-margin range on the hero's margin sign, which Davin
 * put back (2026-12-28). While the program is off (dark launch, M-04) the
 * page stays readable but offers no Apply or Redeem button, only an invite-only notice. Claim on
 * redeem and free samples each have their own switch: the page describes them only while they are
 * on. The customer rating step always shows (Davin, 2026-12-27): a creator has to know before
 * joining that customers rate and review resellers.
 */
export default async function ResellerProgramPage(): Promise<React.ReactElement> {
  if (await isResellerAccount()) {
    redirect('/reseller/dashboard');
  }

  const enabled = await isResellerProgramEnabled();
  const [claimOn, trialDays] = await Promise.all([
    isResellerClaimEnabled(),
    enabled ? sampleTrialDays() : null,
  ]);
  const { t, language } = await getServerLocaleTools();
  const count = (value: number): string =>
    new Intl.NumberFormat(language).format(value);

  const names: Record<Party, string> = {
    davintrade: 'DavinTrade',
    you: t('reseller.landing.actor_you'),
    customer: t('reseller.landing.actor_customer'),
  };

  type Step = {
    flow: Party[];
    lanes: string;
    title: string;
    text: string;
  };

  const payWholesale: Step = {
    flow: ['you', 'davintrade'],
    lanes: LANES.platform,
    title: t('reseller.landing.step5_title'),
    text: t('reseller.landing.step5_text'),
  };

  // The length of the code DavinTrade may give for an accepted appeal.
  const appealDays = claimOn
    ? ((await getResellerSettings()).settings.codeDurationDays.value as number)
    : 0;

  // With claim on redeem the customer gets the code before the wholesale payment, and PRO starts
  // by itself; a code that does not work can be appealed. Without it the code is delivered only
  // once it is unlocked.
  const delivery: Step[] = claimOn
    ? [
        {
          flow: ['you', 'customer'],
          lanes: LANES.sale,
          title: t('reseller.landing.send_title'),
          text: t('reseller.landing.send_text'),
        },
        {
          flow: ['customer', 'you'],
          lanes: LANES.sale,
          title: t('reseller.landing.problem_title'),
          text: t('reseller.landing.problem_text'),
        },
        payWholesale,
        {
          flow: ['davintrade', 'customer'],
          lanes: LANES.all,
          title: t('reseller.landing.auto_title'),
          text: t('reseller.landing.auto_text'),
        },
        {
          flow: ['customer', 'davintrade'],
          lanes: LANES.all,
          title: t('reseller.landing.appeal_title'),
          text: fill(t('reseller.landing.appeal_text'), {
            days: count(appealDays),
          }),
        },
      ]
    : [
        payWholesale,
        {
          flow: ['davintrade', 'you', 'customer'],
          lanes: LANES.all,
          title: t('reseller.landing.step6_title'),
          text: t('reseller.landing.step6_text'),
        },
      ];

  const steps: Step[] = [
    {
      flow: ['you', 'davintrade'],
      lanes: LANES.platform,
      title: t('reseller.landing.step1_title'),
      text: t('reseller.landing.step1_text'),
    },
    {
      flow: ['davintrade', 'you'],
      lanes: LANES.platform,
      title: t('reseller.landing.step2_title'),
      text: t('reseller.landing.step2_text'),
    },
    {
      flow: ['you', 'davintrade'],
      lanes: LANES.platform,
      title: t('reseller.landing.step3_title'),
      text: t('reseller.landing.step3_text'),
    },
    {
      flow: ['customer', 'you'],
      lanes: LANES.sale,
      title: t('reseller.landing.step4_title'),
      text: t('reseller.landing.step4_text'),
    },
    ...delivery,
    {
      flow: ['customer', 'you'],
      lanes: LANES.sale,
      title: t('reseller.landing.reviews_title'),
      text: t('reseller.landing.reviews_text'),
    },
    {
      flow: ['davintrade', 'you'],
      lanes: LANES.platform,
      title: t('reseller.landing.step7_title'),
      text: t('reseller.landing.step7_text'),
    },
  ];

  const notes: Array<{ title: string; text: string }> = [
    {
      title: t('reseller.landing.topup_title'),
      text: fill(t('reseller.landing.topup_text'), {
        current: count(10),
        added: count(30),
        total: count(40),
        max: count(365),
      }),
    },
  ];
  if (claimOn) {
    notes.push({
      title: t('reseller.landing.trust_title'),
      text: t('reseller.landing.trust_text'),
    });
  }
  if (trialDays !== null) {
    notes.push({
      title: t('reseller.landing.samples_title'),
      text: fill(t('reseller.landing.samples_text'), {
        days: count(trialDays),
      }),
    });
  }

  const rules = [
    t('reseller.landing.rule_approval'),
    t('reseller.landing.rule_organic'),
    t('reseller.landing.rule_audience'),
    t('reseller.landing.rule_disclosure'),
    t('reseller.landing.rule_tax'),
  ];

  const email = (
    <a
      href={`mailto:${SUPPORT_EMAIL}`}
      className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
    >
      {fill(t('reseller.landing.apply_email'), { email: SUPPORT_EMAIL })}
    </a>
  );

  // Dark launch: no button that leads to a disabled screen, just a plain notice.
  const contact = enabled ? (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          asChild
          className="h-auto whitespace-normal bg-amber-500 px-6 py-3 text-base font-bold text-slate-950 hover:bg-amber-400"
        >
          <Link href="/reseller/apply" prefetch={false}>
            {t('reseller.landing.apply')}
          </Link>
        </Button>
        <Button
          asChild
          variant="outline"
          className="h-auto whitespace-normal px-6 py-3 text-base font-semibold"
        >
          <Link href="/reseller/directory" prefetch={false}>
            {t('reseller.landing.verify')}
          </Link>
        </Button>
      </div>
      <Link
        href="/redeem"
        prefetch={false}
        className="text-sm font-semibold text-amber-700 underline underline-offset-4 dark:text-amber-400"
      >
        {t('reseller.landing.redeem')}
      </Link>
      {email}
    </div>
  ) : (
    <div
      role="status"
      className="max-w-2xl space-y-2 rounded-xl border border-amber-500/40 bg-background/60 p-4"
    >
      <p className="font-bold">{t('reseller.landing.unavailable_title')}</p>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {t('reseller.landing.unavailable_text')}
      </p>
      {email}
    </div>
  );

  return (
    <div className="bg-background text-foreground">
      <div className="container mx-auto max-w-5xl px-4 md:px-6">
        <ResellerHero
          text={{
            title: t('reseller.landing.hero_title'),
            subtitle: t('reseller.landing.hero_subtitle'),
            subtitleHighlight: t('reseller.landing.hero_subtitle_highlight'),
            stepsTitle: t('reseller.landing.hero_steps_title'),
            imageAlt: t('reseller.landing.hero_image_alt'),
            codes: t('reseller.landing.hero_step_codes'),
            guidance: t('reseller.landing.hero_step_guidance'),
            sell: t('reseller.landing.hero_step_sell'),
            margin: t('reseller.landing.hero_step_margin'),
            marginHighlight: t('reseller.landing.hero_step_margin_highlight'),
            marginRange: t('reseller.landing.hero_step_margin_range'),
            redeem: t('reseller.landing.hero_step_redeem'),
            reviews: t('reseller.landing.hero_step_reviews'),
            bonus: t('reseller.landing.hero_step_bonus'),
            bonusHighlight: t('reseller.landing.hero_step_bonus_highlight'),
          }}
        />

        <section className="space-y-6 py-10">
          {contact}
          <p className="text-sm">
            <Link
              href="/reseller/dashboard"
              prefetch={false}
              className="font-semibold text-amber-700 underline underline-offset-4 dark:text-amber-400"
            >
              {t('reseller.landing.signin')}
            </Link>
          </p>
        </section>

        <section
          aria-labelledby="how-it-works"
          className="border-t border-border py-14"
        >
          <h2 id="how-it-works" className="text-2xl font-bold sm:text-3xl">
            {t('reseller.landing.how_title')}
          </h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">
            {t(
              claimOn
                ? 'reseller.landing.how_intro_claim'
                : 'reseller.landing.how_intro'
            )}
          </p>

          <div className="relative mt-8">
            {/* the three lanes behind the steps */}
            <div
              aria-hidden="true"
              className="absolute inset-0 hidden grid-cols-3 gap-4 md:grid"
            >
              <div className="rounded-2xl bg-muted/50" />
              <div className="rounded-2xl bg-amber-500/10" />
              <div className="rounded-2xl bg-muted/50" />
            </div>
            <div
              aria-hidden="true"
              className="relative hidden grid-cols-3 gap-4 py-4 text-center text-sm font-bold md:grid"
            >
              <span>{names.davintrade}</span>
              <span className="text-amber-700 dark:text-amber-400">
                {names.you}
              </span>
              <span>{names.customer}</span>
            </div>

            <ol className="relative space-y-4 md:pb-4">
              {steps.map((step, index) => (
                <li
                  key={step.title}
                  className="md:grid md:grid-cols-3 md:gap-4"
                >
                  <div
                    className={`rounded-xl border border-border bg-card p-5 text-card-foreground md:mx-3 ${step.lanes}`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500 text-sm font-extrabold text-slate-950">
                        {count(index + 1)}
                      </span>
                      <div className="min-w-0 space-y-2">
                        <h3 className="font-bold leading-8">{step.title}</h3>
                        <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                          {step.flow.map((party, position) => (
                            <span
                              key={party}
                              className="flex items-center gap-1.5"
                            >
                              {position > 0 && (
                                <ArrowRight
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 rtl:-scale-x-100"
                                />
                              )}
                              {names[party]}
                            </span>
                          ))}
                        </p>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          {step.text}
                        </p>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="mt-8 space-y-4">
            {notes.map((note) => (
              <div
                key={note.title}
                className="rounded-xl border border-border bg-card p-5 text-card-foreground"
              >
                <h3 className="font-bold">{note.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {note.text}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section
          aria-labelledby="what-you-earn"
          className="border-t border-border py-14"
        >
          <h2 id="what-you-earn" className="text-2xl font-bold sm:text-3xl">
            {t('reseller.landing.earn_title')}
          </h2>

          <div className="mt-8 grid gap-10 md:grid-cols-2">
            <div className="space-y-3">
              <h3 className="text-lg font-bold">
                {t('reseller.landing.margin_title')}
              </h3>
              <p className="text-balance text-2xl font-extrabold text-amber-700 dark:text-amber-400">
                {t('reseller.landing.margin_value')}
              </p>
              <p className="leading-relaxed text-muted-foreground">
                {t('reseller.landing.margin_text')}
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-lg font-bold">
                {t('reseller.landing.bonus_title')}
              </h3>
              <p className="text-balance text-2xl font-extrabold text-amber-700 dark:text-amber-400">
                {t('reseller.landing.bonus_value')}
              </p>
              <p className="leading-relaxed text-muted-foreground">
                {t('reseller.landing.bonus_text')}
              </p>
              <h4 className="pt-2 font-semibold">
                {t('reseller.landing.formula_title')}
              </h4>
              <p className="leading-relaxed text-muted-foreground">
                {t('reseller.landing.formula')}
              </p>
              <h4 className="pt-2 font-semibold">
                {t('reseller.landing.payout_title')}
              </h4>
              <p className="leading-relaxed text-muted-foreground">
                {t('reseller.landing.payout')}
              </p>
              <h4 className="pt-2 font-semibold">
                {t('reseller.landing.rules_title')}
              </h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {rules.map((rule) => (
                  <li key={rule} className="flex gap-2">
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                    />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p className="mt-10 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {t('reseller.landing.terms_note')}
          </p>
        </section>

        <section className="border-t border-border py-14">
          <h2 className="text-2xl font-bold sm:text-3xl">
            {t('reseller.landing.support_title')}
          </h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">
            {t('reseller.landing.support_text')}
          </p>
        </section>

        <section className="mb-16 space-y-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6 md:p-10">
          <h2 className="text-2xl font-bold sm:text-3xl">
            {t('reseller.landing.join_title')}
          </h2>
          <p className="max-w-2xl leading-relaxed text-muted-foreground">
            {t('reseller.landing.join_text')}
          </p>
          {contact}
        </section>
      </div>
    </div>
  );
}
