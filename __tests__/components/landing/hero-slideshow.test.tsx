/**
 * The hero slideshow: one picture per kind of user DavinTrade is built for, in the owner's order.
 * It rotates by itself, so it must be possible to stop it, and it must not move for a visitor who
 * asks for reduced motion.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';

import { HeroSlideshow } from '@/components/landing/hero-slideshow';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}));

const USERS = [
  'Analysts',
  'Gold businesses',
  'News media',
  'Individual gold investors',
  'Financial institutions',
];
const PICTURES = [
  'davintrade-hero-ai-analyst.jpeg',
  'davintrade-hero-gold-shop.jpeg',
  'davintrade-hero-news-studio.jpeg',
  'davintrade-hero-home-investor.jpeg',
  'davintrade-hero-executive-office.jpeg',
];
const ALT = 'DavinTrade mascot studying mathematical formulas and charts';

/** The slide a visitor sees: the hidden ones are out of the accessibility tree. */
const shown = (): string | null =>
  screen.getByRole('group').getAttribute('aria-label');
const pictureSources = (): string[] =>
  Array.from(document.querySelectorAll('img')).map(
    (image) => image.getAttribute('src') ?? ''
  );
const wait = (ms: number): void => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
};
const reduceMotion = (matches: boolean): void => {
  window.matchMedia = jest.fn().mockReturnValue({ matches }) as never;
};

beforeEach(() => {
  jest.useFakeTimers();
  reduceMotion(false);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('HeroSlideshow', () => {
  it('opens on the first picture and holds only the next one ready', () => {
    render(<HeroSlideshow />);

    expect(shown()).toBe('Analysts');
    const images = Array.from(document.querySelectorAll('img'));
    expect(images).toHaveLength(2);
    expect(images[0]?.getAttribute('src')).toContain(PICTURES[0]);
    expect(images[0]).toHaveAttribute('alt', ALT);
    expect(images[0]).toHaveAttribute('loading', 'eager');
    expect(images[0]).toHaveAttribute('fetchpriority', 'high');
    expect(images[1]).toHaveAttribute('loading', 'lazy');
  });

  it('shows the five kinds of user in order, six seconds each, then starts again', () => {
    render(<HeroSlideshow />);

    const seen = [shown()];
    for (let step = 0; step < USERS.length; step += 1) {
      wait(6000);
      seen.push(shown());
    }

    expect(seen).toEqual([...USERS, USERS[0]]);
    expect(pictureSources()).toHaveLength(PICTURES.length);
    PICTURES.forEach((picture, at) => {
      expect(pictureSources()[at]).toContain(picture);
    });
  });

  it('shows the slide of a chosen dot and stops rotating', () => {
    render(<HeroSlideshow />);

    fireEvent.click(screen.getByRole('button', { name: 'News media' }));
    wait(20000);

    expect(shown()).toBe('News media');
    expect(screen.getByRole('button', { name: 'News media' })).toHaveAttribute(
      'aria-current',
      'true'
    );
  });

  it('stops on pause and goes on with play', () => {
    render(<HeroSlideshow />);

    fireEvent.click(screen.getByRole('button', { name: 'Pause slideshow' }));
    wait(20000);
    expect(shown()).toBe('Analysts');

    fireEvent.click(screen.getByRole('button', { name: 'Play slideshow' }));
    wait(6000);
    expect(shown()).toBe('Gold businesses');
  });

  it('does not rotate for a visitor who asks for reduced motion', () => {
    reduceMotion(true);
    render(<HeroSlideshow />);

    wait(20000);

    expect(shown()).toBe('Analysts');
    expect(
      screen.getByRole('button', { name: 'Play slideshow' })
    ).toBeInTheDocument();
  });

  it('follows a swipe in both directions, round the ends', () => {
    render(<HeroSlideshow />);
    const swipe = (from: number, to: number): void => {
      const area = screen.getByRole('group').parentElement as HTMLElement;
      fireEvent.touchStart(area, { touches: [{ clientX: from }] });
      fireEvent.touchEnd(area, { changedTouches: [{ clientX: to }] });
    };

    swipe(100, 250);
    expect(shown()).toBe('Financial institutions');
    swipe(250, 100);
    expect(shown()).toBe('Analysts');
    swipe(200, 180); // a tap that wanders is not a swipe
    expect(shown()).toBe('Analysts');
  });
});
