/**
 * Regression: toggling the theme replaced the whole site with the global error
 * page. A tab opened before a deployment asks for a Server Action the new build
 * does not have, so the call rejects (UnrecognizedActionError). saveSettings()
 * ran it inside startTransition() without a catch, and React hands a rejected
 * transition to the nearest error boundary above the provider -- which, for a
 * provider mounted in the root layout, is app/global-error.tsx. The same
 * happens for any other failed call (offline, a 500, a timeout).
 */

import React from 'react';
import { act, render, screen } from '@testing-library/react';

import {
  AppearanceProvider,
  useAppearance,
} from '@/components/providers/appearance-provider';

const mockSave = jest.fn();
jest.mock('@/app/actions/appearance', () => ({
  saveAppearanceAction: (...args: unknown[]) => mockSave(...args),
}));

class Boundary extends React.Component<
  { children: React.ReactNode },
  { crashed: boolean }
> {
  state = { crashed: false };
  static getDerivedStateFromError(): { crashed: boolean } {
    return { crashed: true };
  }
  render(): React.ReactNode {
    return this.state.crashed ? <p>crashed</p> : this.props.children;
  }
}

let appearance: ReturnType<typeof useAppearance>;

function Probe(): React.ReactElement {
  appearance = useAppearance();
  return <p data-testid="theme">{appearance.resolvedTheme}</p>;
}

describe('AppearanceProvider when saving fails', () => {
  beforeEach(() => {
    mockSave.mockReset();
  });

  it('keeps the page and the chosen theme, and reports that nothing was saved', async () => {
    mockSave.mockRejectedValue(
      new Error('Server Action "abc" was not found on the server.')
    );
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    render(
      <Boundary>
        <AppearanceProvider>
          <Probe />
        </AppearanceProvider>
      </Boundary>
    );

    let saved: boolean | 'pending' = 'pending';
    await act(async () => {
      appearance.updateSettings({ theme: 'dark' });
      void appearance.saveSettings({ theme: 'dark' }).then((result) => {
        saved = result;
      });
    });

    expect(screen.queryByText('crashed')).not.toBeInTheDocument();
    expect(screen.getByTestId('theme')).toHaveTextContent('dark');
    expect(document.documentElement).toHaveClass('dark');
    expect(saved).toBe(false);
    warn.mockRestore();
  });
});
