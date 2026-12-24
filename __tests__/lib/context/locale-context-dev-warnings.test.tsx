/**
 * LocaleProvider hydrating a chunked language under React's development build:
 * no warning. Calling `use()` only while the dictionary was still loading made
 * React report "This library called use() to suspend in a previous render but
 * did not call use() when it finished" on every such page.
 *
 * @module __tests__/lib/context/locale-context-dev-warnings.test
 */

import th from '@/lib/i18n/dictionaries/th.json';

const KEY = 'Help Centre';
const thaiText = (th as Record<string, string>)[KEY] as string;

describe('LocaleProvider hydrating a chunked language', () => {
  it('suspends and resumes without a React warning', async () => {
    const errors: unknown[] = [];
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation((...args) => {
        errors.push(args.join(' '));
      });
    const container = document.createElement('div');
    document.body.appendChild(container);

    await jest.isolateModulesAsync(async () => {
      jest.doMock('next/navigation', () => ({ usePathname: () => '/about' }));
      jest.doMock('@/app/actions/locale', () => ({
        syncLocaleCookiesAction: () => Promise.resolve({ success: true }),
      }));

      // A chunk arrives over the network, not within the same tick: React then
      // gives the render up and starts it again, which is where it warned.
      jest.doMock('@/lib/i18n/client-dictionaries', () => {
        const real = jest.requireActual<
          typeof import('@/lib/i18n/client-dictionaries')
        >('@/lib/i18n/client-dictionaries');
        let slow: Promise<unknown> | undefined;
        return {
          ...real,
          loadDictionary: (language: string) => {
            if (language !== 'th') return real.loadDictionary(language);
            slow ??= new Promise((resolve) => {
              void real
                .loadDictionary(language)
                .then((d) => setTimeout(() => resolve(d), 30));
            });
            return slow;
          },
        };
      });

      const React = require('react') as typeof import('react');
      const { hydrateRoot } =
        require('react-dom/client') as typeof import('react-dom/client');
      const { LocaleProvider, useLocale } =
        require('@/lib/context/locale-context') as typeof import('@/lib/context/locale-context');
      const { defaultPreferences, LOCALE_STORAGE_KEY } =
        require('@/lib/i18n/locale-resolver') as typeof import('@/lib/i18n/locale-resolver');

      const preferences = {
        ...defaultPreferences,
        language: 'th',
        timezone: 'Europe/London',
        timezoneSetByUser: true,
      };
      localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(preferences));

      function Probe(): React.ReactElement {
        const { t } = useLocale();
        return React.createElement('p', null, t(KEY));
      }

      container.innerHTML = `<!--$--><p>${thaiText}</p><!--/$-->`;
      const tree = React.createElement(
        React.Suspense,
        { fallback: null },
        React.createElement(
          LocaleProvider,
          {
            initialPreferences: preferences,
            detectedTimezone: 'Europe/London',
          },
          React.createElement(Probe)
        )
      );
      // as the app router does it
      React.startTransition(() => {
        hydrateRoot(container, tree);
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    consoleError.mockRestore();

    expect(errors).toEqual([]);
    expect(container).toHaveTextContent(thaiText);
    container.remove();
  });
});
