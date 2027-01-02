import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

import { Button } from '@/components/ui/button';

export type RemitterLandingText = {
  heroTitle: string;
  feeRange: string;
  heroImageAlt: string;
  howTitle: string;
  steps: [string, string, string, string, string, string];
  countriesTitle: string;
  countriesImageAlt: string;
  ctaText: string;
  ctaButton: string;
};

const HERO_IMAGE = '/remittance-agent/Image1.jpeg';
const MAP_IMAGE = '/remittance-agent/Image2.jpeg';

/**
 * Inserts the highlighted fee range where each translation places `{range}`,
 * wrapping it in `<bdi>` so bidirectional languages keep the range order.
 */
function withRange(
  template: string,
  range: string,
  className: string
): React.ReactNode {
  const [before, after = ''] = template.split('{range}');
  return (
    <>
      {before}
      <bdi className={className}>{range}</bdi>
      {after}
    </>
  );
}

/**
 * Public landing view for `/remitter`: concise overview of how the remittance
 * agent model works, the 13 eligible countries map, and the call to action to
 * open a remittance agent account. Detailed eligibility criteria and terms live
 * on the dedicated account-opening page (`applyHref`).
 */
export function RemitterLanding({
  text,
  stepNumbers,
  applyHref,
}: {
  text: RemitterLandingText;
  stepNumbers: [string, string, string, string, string, string];
  applyHref?: string;
}): React.ReactElement {
  const lastIndex = text.steps.length - 1;

  return (
    <div className="bg-background text-foreground">
      <div className="container mx-auto px-4 md:px-6">
        <section
          aria-labelledby="remitter-hero-title"
          className="py-10 md:py-12"
        >
          <h1
            id="remitter-hero-title"
            className="text-balance text-center text-3xl font-extrabold leading-tight tracking-tight text-amber-600 dark:text-amber-400 sm:text-5xl lg:text-6xl"
          >
            {withRange(text.heroTitle, text.feeRange, 'whitespace-nowrap')}
          </h1>

          <div className="relative mt-8 aspect-[2986/1280] w-full overflow-hidden rounded-2xl border border-border/60 shadow-lg">
            <Image
              src={HERO_IMAGE}
              alt={text.heroImageAlt}
              fill
              loading="eager"
              fetchPriority="high"
              sizes="(max-width: 1400px) 100vw, 1352px"
              className="object-cover"
            />
          </div>
        </section>

        <section
          aria-labelledby="remitter-how-it-works"
          className="border-t border-border py-12 md:py-14"
        >
          <h2
            id="remitter-how-it-works"
            className="text-center text-2xl font-bold sm:text-3xl"
          >
            {text.howTitle}
          </h2>

          <ol className="mx-auto mt-8 grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {text.steps.map((step, index) => (
              <li
                key={stepNumbers[index]}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 text-card-foreground"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500 text-sm font-extrabold text-slate-950">
                  {stepNumbers[index]}
                </span>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {index === lastIndex
                    ? withRange(
                        step,
                        text.feeRange,
                        'whitespace-nowrap font-bold text-amber-700 dark:text-amber-400'
                      )
                    : step}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section
          aria-labelledby="remitter-countries"
          className="border-t border-border py-12 md:py-14"
        >
          <h2
            id="remitter-countries"
            className="text-balance text-center text-2xl font-bold sm:text-3xl"
          >
            {text.countriesTitle}
          </h2>

          <div className="relative mt-8 aspect-[2986/1058] w-full overflow-hidden rounded-2xl border border-border/60 shadow-lg">
            <Image
              src={MAP_IMAGE}
              alt={text.countriesImageAlt}
              fill
              sizes="(max-width: 1400px) 100vw, 1352px"
              className="object-cover"
            />
          </div>
        </section>

        <section
          aria-labelledby="remitter-cta-text"
          className="mb-16 mt-4 flex flex-col items-center gap-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6 text-center md:p-10"
        >
          <p
            id="remitter-cta-text"
            className="max-w-3xl text-balance text-base leading-relaxed text-foreground sm:text-lg"
          >
            {text.ctaText}
          </p>
          {applyHref ? (
            <Button
              asChild
              className="h-auto whitespace-normal bg-amber-500 px-6 py-3 text-base font-bold text-slate-950 hover:bg-amber-400"
            >
              <Link href={applyHref} prefetch={false}>
                <span>{text.ctaButton}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="ms-2 h-4 w-4 shrink-0 rtl:-scale-x-100"
                />
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              disabled
              className="h-auto whitespace-normal bg-amber-500 px-6 py-3 text-base font-bold text-slate-950 hover:bg-amber-500 disabled:cursor-default disabled:opacity-95"
            >
              <span>{text.ctaButton}</span>
              <ArrowRight
                aria-hidden="true"
                className="ms-2 h-4 w-4 shrink-0 rtl:-scale-x-100"
              />
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}
