/**
 * The sidebar's Zoom menu: three timeframe profiles beside the sidebar, the one
 * on screen checked.
 */

import React from 'react';
import { render as rtlRender, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { ZoomMenu } from '@/components/sidebar/zoom-menu';
import type { ZoomProfileId } from '@/lib/charts/zoom-profiles';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

function render(ui: React.ReactElement) {
  return rtlRender(ui, {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <LocaleProvider>{children}</LocaleProvider>
    ),
  });
}

const open = async (): Promise<void> => {
  await userEvent.click(screen.getByTestId('zoom-menu-trigger'));
};

describe('ZoomMenu', () => {
  beforeEach(() => {
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
  });

  it('is a "Zoom" item that opens the three profiles', async () => {
    render(<ZoomMenu activeProfileId="M15_M5" onSelectProfile={jest.fn()} />);
    expect(screen.getByTestId('zoom-menu-trigger')).toHaveTextContent('Zoom');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await open();

    expect(
      screen.getAllByRole('menuitemradio').map((item) => item.textContent)
    ).toEqual([
      'M15 - M5 (Full Functionalities)',
      'H1 - M15 (View Only)',
      'H4 - H1 (View Only)',
    ]);
  });

  it.each<ZoomProfileId>(['M15_M5', 'H1_M15', 'H4_H1'])(
    'checks %s alone when it is on screen',
    async (id) => {
      render(<ZoomMenu activeProfileId={id} onSelectProfile={jest.fn()} />);
      await open();

      for (const item of screen.getAllByRole('menuitemradio')) {
        expect(item).toHaveAttribute(
          'aria-checked',
          String(item.getAttribute('data-testid') === `zoom-profile-${id}`)
        );
      }
    }
  );

  it('hands the chosen profile back and closes', async () => {
    const onSelect = jest.fn();
    render(<ZoomMenu activeProfileId="M15_M5" onSelectProfile={onSelect} />);
    await open();

    await userEvent.click(screen.getByTestId('zoom-profile-H4_H1'));

    expect(onSelect).toHaveBeenCalledWith('H4_H1');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('keeps its name on the collapsed sidebar rail', () => {
    render(
      <ZoomMenu
        activeProfileId="M15_M5"
        onSelectProfile={jest.fn()}
        isCollapsed
      />
    );
    const trigger = screen.getByRole('button', { name: 'Zoom' });
    expect(trigger).toHaveAttribute('title', 'Zoom');
    expect(trigger).not.toHaveTextContent('Zoom');
  });
});
