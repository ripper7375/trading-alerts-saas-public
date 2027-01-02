import Image from 'next/image';

/** The hero's texts, already translated. A `{highlight}` marks where the accented phrase goes. */
export type ResellerHeroText = {
  title: string;
  subtitle: string;
  subtitleHighlight: string;
  stepsTitle: string;
  imageAlt: string;
  codes: string;
  guidance: string;
  sell: string;
  margin: string;
  marginHighlight: string;
  marginRange: string;
  redeem: string;
  reviews: string;
  bonus: string;
  bonusHighlight: string;
};

const IMAGE = '/reseller-program/reseller-hero.jpg';

/** Puts `phrase` where the translation says, so each language keeps its own word order. */
function accent(
  template: string,
  phrase: string,
  className: string
): React.ReactNode {
  const [before, after = ''] = template.split('{highlight}');
  return (
    <>
      {before}
      <strong className={className}>{phrase}</strong>
      {after}
    </>
  );
}

/**
 * The top of `/reseller`: the question to a content creator, then the program in seven signs.
 * From `lg` the signs lie on the empty right half of the picture (physically right, so the
 * characters stay clear in right-to-left languages too); below that they follow it. The box is at
 * least as tall as the picture's own ratio and grows when a translation needs more room.
 */
export function ResellerHero({
  text,
}: {
  text: ResellerHeroText;
}): React.ReactElement {
  const gold = 'text-amber-400';

  const signs: Array<{ id: string; content: React.ReactNode }> = [
    { id: 'sign-codes', content: text.codes },
    { id: 'sign-guidance', content: text.guidance },
    { id: 'sign-sell', content: text.sell },
    {
      id: 'sign-margin',
      content: (
        <>
          {accent(text.margin, text.marginHighlight, gold)}{' '}
          <bdi className={`whitespace-nowrap text-[0.8em] ${gold}`}>
            {text.marginRange}
          </bdi>
        </>
      ),
    },
    { id: 'sign-redeem', content: text.redeem },
    { id: 'sign-reviews', content: text.reviews },
    {
      id: 'sign-bonus',
      content: accent(text.bonus, text.bonusHighlight, gold),
    },
  ];

  return (
    <section aria-labelledby="reseller-hero-title" className="pt-10 md:pt-12">
      <div className="space-y-2 text-center">
        <h1
          id="reseller-hero-title"
          className="text-balance text-3xl font-extrabold leading-tight tracking-tight text-amber-600 dark:text-amber-400 sm:text-5xl lg:text-6xl"
        >
          {text.title}
        </h1>
        <p className="text-balance text-xl leading-snug sm:text-2xl lg:text-4xl">
          {accent(text.subtitle, text.subtitleHighlight, 'font-extrabold')}
        </p>
      </div>

      <div className="relative mt-8 [container-type:inline-size]">
        <div className="relative aspect-[2986/1280] overflow-hidden rounded-2xl lg:absolute lg:inset-0 lg:aspect-auto">
          <Image
            src={IMAGE}
            alt={text.imageAlt}
            fill
            loading="eager"
            fetchPriority="high"
            sizes="(max-width: 1400px) 100vw, 1352px"
            className="object-cover object-left-bottom"
          />
        </div>

        <div className="mt-6 lg:relative lg:ml-auto lg:mr-[3.4cqw] lg:mt-0 lg:flex lg:min-h-[42.87cqw] lg:w-[36%] lg:flex-col lg:justify-center lg:gap-[0.8cqw] lg:py-[2cqw] xl:w-[31.5%]">
          <h2 className="mb-3 text-center text-2xl font-extrabold lg:mb-0 lg:text-[length:clamp(1.1rem,1.9cqw,1.6rem)] lg:leading-tight lg:text-white lg:drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
            {text.stepsTitle}
          </h2>
          <ol className="space-y-2 lg:flex lg:flex-col lg:gap-[0.7cqw] lg:space-y-0">
            {signs.map((sign) => (
              <li
                key={sign.id}
                className="rounded-xl bg-black px-3 py-2.5 text-center text-sm font-bold leading-snug text-white ring-1 ring-white/15 lg:rounded-lg lg:bg-black/80 lg:px-2.5 lg:py-[0.48cqw] lg:text-[length:clamp(0.6875rem,0.86cqw,0.78rem)] lg:backdrop-blur-[2px]"
              >
                {sign.content}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
