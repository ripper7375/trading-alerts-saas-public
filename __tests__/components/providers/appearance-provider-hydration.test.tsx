/**
 * The first render in the browser must say what the server rendered, or React
 * throws the page away and draws it again ("Hydration failed"). The server
 * cannot know the visitor's OS colour scheme, so 'system' renders as dark there
 * and is corrected after mounting.
 */

import { render, screen } from '@testing-library/react';

import {
  AppearanceProvider,
  useAppearance,
} from '@/components/providers/appearance-provider';
import { DEFAULT_APPEARANCE_SETTINGS } from '@/lib/appearance/types';

jest.mock('@/app/actions/appearance', () => ({
  saveAppearanceAction: jest.fn(),
}));

const rendered: string[] = [];

function Theme(): React.ReactElement {
  const { resolvedTheme } = useAppearance();
  rendered.push(resolvedTheme);
  return <p data-testid="theme">{resolvedTheme}</p>;
}

const page = (
  <AppearanceProvider
    initialSettings={{ ...DEFAULT_APPEARANCE_SETTINGS, theme: 'system' }}
  >
    <Theme />
  </AppearanceProvider>
);

beforeEach(() => {
  // a visitor whose operating system is in light mode
  window.matchMedia = jest.fn().mockReturnValue({
    matches: false,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }) as unknown as typeof window.matchMedia;
});

describe("AppearanceProvider with the 'system' theme", () => {
  it('renders first what the server renders, not the OS setting', () => {
    rendered.length = 0;

    render(page);

    expect(rendered[0]).toBe('dark');
  });

  it('follows the OS setting once mounted', () => {
    render(page);

    expect(screen.getByTestId('theme')).toHaveTextContent('light');
    expect(document.documentElement).toHaveClass('light');
  });
});
