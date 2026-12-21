/**
 * UB-1b: the user-ban subpaths of `@trading-alerts/types` resolve in operation-service.
 *
 * The package is a `file:` dependency that resolves to its `dist/`, so `npm run build --prefix
 * packages/types` must run first (`npm run build` and the Dockerfile do). ts-jest checks the types
 * of these imports; the assertions check that the built files load. Nothing calls them yet: the
 * engine (UB-6) and the ban service (UB-2) are the first consumers.
 */

import {
  UB_RULES,
  parseUbSignalEnvelope,
  type UbMode,
} from '@trading-alerts/types/user-ban';
import {
  CLIENT_IP_PROFILE_UNTRUSTED,
  parseKeyring,
  resolveClientIp,
  type UbKeyring,
} from '@trading-alerts/types/user-ban-server';

describe('@trading-alerts/types user-ban subpaths (operation-service)', () => {
  it('resolves the isomorphic subpath', () => {
    const mode: UbMode = 'off';
    expect(mode).toBe('off');
    expect(UB_RULES).toHaveLength(25);
    expect(parseUbSignalEnvelope({}).success).toBe(false);
  });

  it('resolves the Node subpath', () => {
    const none: UbKeyring | null = null;
    expect(none).toBeNull();
    expect(() => parseKeyring({})).toThrow('UB_KEYRING is not set');
    expect(
      resolveClientIp(
        { 'x-real-ip': '203.0.113.7' },
        CLIENT_IP_PROFILE_UNTRUSTED
      ).trusted
    ).toBe(false);
  });
});
