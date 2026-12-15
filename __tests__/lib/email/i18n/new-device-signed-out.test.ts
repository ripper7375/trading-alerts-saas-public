/**
 * @jest-environment node
 */
/**
 * WS-21: the sign-in alert can also say that devices were signed out (WS-22 is
 * the only producer). One message key, `newDevice.signedOut`, with a
 * `{devices}` placeholder, lives in every locale of the e-mail catalog; the
 * template shows it only when the list is not empty, and escapes the names.
 */
import { EMAIL_CATALOGS } from '@/lib/email/i18n/catalog';
import { buildNewDeviceLoginEmail } from '@/lib/email/i18n/templates';
import { resolveEmailLocale } from '@/lib/email/i18n';

const KEY = 'newDevice.signedOut';

const details = {
  device: 'Desktop',
  browser: 'Chrome 126',
  os: 'Windows 10/11',
  location: 'Bangkok, Unknown, Thailand',
  ipAddress: '203.0.113.7',
  timestamp: new Date('2026-12-15T10:00:00Z'),
};

const english = resolveEmailLocale({ language: 'en-US' });

describe('newDevice.signedOut in the e-mail catalog', () => {
  const catalogs = Object.entries(EMAIL_CATALOGS) as [
    string,
    Record<string, string>,
  ][];

  it('covers all 20 locales', () => {
    expect(catalogs).toHaveLength(20);
  });

  it.each(catalogs)(
    '%s has the text, with the {devices} placeholder',
    (_l, c) => {
      expect(typeof c[KEY]).toBe('string');
      expect(c[KEY]).toContain('{devices}');
    }
  );

  it.each(
    catalogs.filter(
      ([language]) => language !== 'en-US' && language !== 'en-GB'
    )
  )('%s is translated, not the English text', (_l, c) => {
    expect(c[KEY]).not.toBe(EMAIL_CATALOGS['en-US'][KEY as never]);
  });
});

describe('buildNewDeviceLoginEmail with signed-out devices', () => {
  it('lists the signed-out devices', () => {
    const { html } = buildNewDeviceLoginEmail(english, {
      name: 'Alice',
      details: {
        ...details,
        signedOutDevices: ['Chrome on Windows', 'Safari'],
      },
    });
    expect(html).toContain('Chrome on Windows, Safari');
  });

  it.each([undefined, []])('says nothing about it for %j', (list) => {
    const { html } = buildNewDeviceLoginEmail(english, {
      name: 'Alice',
      details: { ...details, signedOutDevices: list as string[] | undefined },
    });
    const text = (EMAIL_CATALOGS['en-US'] as Record<string, string>)[KEY] ?? '';
    expect(text).not.toBe('');
    expect(html).not.toContain(text.split('{devices}')[0]);
  });

  it('escapes a device name', () => {
    const { html } = buildNewDeviceLoginEmail(english, {
      name: 'Alice',
      details: { ...details, signedOutDevices: ['<script>x</script>'] },
    });
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
