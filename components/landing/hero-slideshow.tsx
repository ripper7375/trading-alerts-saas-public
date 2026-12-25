'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Pause, Play } from 'lucide-react';
import { useLocale } from '@/lib/context/locale-context';
import { cn } from '@/lib/utils';

const SLIDE_INTERVAL_MS = 6000;
/** A shorter drag than this is a tap, not a swipe. */
const SWIPE_MIN_PX = 40;

/** One picture per kind of user DavinTrade is built for, in the owner's order. */
const SLIDES = [
  {
    src: '/davintrade-hero-ai-analyst.jpeg',
    key: 'landing.hero.slide_analysts',
    fallback: 'Analysts',
  },
  {
    src: '/davintrade-hero-gold-shop.jpeg',
    key: 'landing.hero.slide_gold_businesses',
    fallback: 'Gold businesses',
  },
  {
    src: '/davintrade-hero-news-studio.jpeg',
    key: 'landing.hero.slide_news_media',
    fallback: 'News media',
  },
  {
    src: '/davintrade-hero-home-investor.jpeg',
    key: 'landing.hero.slide_individual_investors',
    fallback: 'Individual gold investors',
  },
  {
    src: '/davintrade-hero-executive-office.jpeg',
    key: 'landing.hero.slide_institutions',
    fallback: 'Financial institutions',
  },
] as const;

const step = (from: number, by: number): number =>
  (from + by + SLIDES.length) % SLIDES.length;

export function HeroSlideshow(): React.ReactElement {
  const { t } = useLocale();
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  // pictures already asked for; the others are not fetched until their turn is near
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(() => new Set([0]));
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPlaying(false);
    }
  }, []);

  // the picture shown and the one after it, so that a fade never meets an empty frame
  useEffect(() => {
    setLoaded((before) => new Set(before).add(index).add(step(index, 1)));
  }, [index]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(
      () => setIndex((current) => step(current, 1)),
      SLIDE_INTERVAL_MS
    );
    return () => clearTimeout(timer);
  }, [index, playing]);

  /** A visitor who picks a slide is reading it: the rotation stops until Play. */
  const choose = (next: number): void => {
    setPlaying(false);
    setIndex(next);
  };

  const onTouchEnd = (event: React.TouchEvent): void => {
    const start = touchStartX.current;
    const end = event.changedTouches[0]?.clientX;
    touchStartX.current = null;
    if (start === null || end === undefined) return;
    const moved = end - start;
    if (Math.abs(moved) >= SWIPE_MIN_PX)
      choose(step(index, moved < 0 ? 1 : -1));
  };

  const current = SLIDES[index] ?? SLIDES[0];

  return (
    <div
      className="relative"
      role="region"
      aria-roledescription="carousel"
      aria-label={t('landing.hero.slideshow_label', 'Who DavinTrade is for')}
    >
      <div
        className="relative aspect-[2986/1280] touch-pan-y overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800"
        onTouchStart={(event) => {
          touchStartX.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={onTouchEnd}
      >
        {SLIDES.map((slide, at) => (
          <div
            key={slide.src}
            role="group"
            aria-roledescription="slide"
            aria-label={t(slide.key, slide.fallback)}
            aria-hidden={at !== index}
            className={cn(
              'absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none',
              at === index ? 'opacity-100' : 'opacity-0'
            )}
          >
            {loaded.has(at) && (
              <Image
                src={slide.src}
                alt={t(
                  'DavinTrade mascot studying mathematical formulas and charts'
                )}
                fill
                {...(at === 0
                  ? { loading: 'eager', fetchPriority: 'high' }
                  : {})}
                sizes="(max-width: 1400px) 100vw, 1352px"
                className="object-cover"
              />
            )}
          </div>
        ))}
      </div>

      {/* Under the picture on a phone. From md up, along its top edge: the hero's
          buttons sit across the bottom one. */}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 md:pointer-events-none md:absolute md:inset-x-3 md:top-3 md:mt-0 md:justify-between">
        <p
          aria-live={playing ? 'off' : 'polite'}
          className="pointer-events-auto rounded-full bg-black/75 px-3 py-1 text-sm font-semibold text-white"
        >
          {t(current.key, current.fallback)}
        </p>
        <div className="pointer-events-auto flex items-center rounded-full bg-black/75 px-1">
          <button
            type="button"
            onClick={() => setPlaying((before) => !before)}
            aria-label={
              playing
                ? t('landing.hero.slideshow_pause', 'Pause slideshow')
                : t('landing.hero.slideshow_play', 'Play slideshow')
            }
            className="flex h-7 w-7 items-center justify-center rounded-full text-white hover:bg-white/15"
          >
            {playing ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
          </button>
          {SLIDES.map((slide, at) => (
            <button
              key={slide.src}
              type="button"
              onClick={() => choose(at)}
              aria-label={t(slide.key, slide.fallback)}
              aria-current={at === index ? 'true' : undefined}
              className="group flex h-7 w-6 items-center justify-center"
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  at === index
                    ? 'bg-amber-400'
                    : 'bg-white/60 group-hover:bg-white'
                )}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
