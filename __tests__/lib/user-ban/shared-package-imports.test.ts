/**
 * @jest-environment node
 *
 * UB-1b step 4: the two subpaths resolve through the package NAME in the monolith, after the
 * explicit package build (`pnpm --filter @trading-alerts/types run build`; installs here skip
 * lifecycle scripts, so the build is a step of its own). `tsc --noEmit` checks the types of these
 * imports; the assertions below check that the built files load and agree with the source.
 */

import { join } from 'node:path';

import * as isomorphic from '@trading-alerts/types/user-ban';
import * as server from '@trading-alerts/types/user-ban-server';
import type { UbMode, UbSignalEnvelope } from '@trading-alerts/types/user-ban';
import type {
  ResolvedClientIp,
  UbKeyring,
} from '@trading-alerts/types/user-ban-server';

describe('@trading-alerts/types user-ban subpaths (monolith)', () => {
  it('resolves the isomorphic subpath', () => {
    const mode: UbMode = isomorphic.DEFAULT_UB_MODE;
    expect(mode).toBe('off');
    expect(isomorphic.UB_RULES.length).toBe(25);
    expect(isomorphic.UB_CONFIG_REGISTRY.length).toBeGreaterThan(100);
    const envelope: Partial<UbSignalEnvelope> = { v: 1 };
    expect(envelope.v).toBe(1);
  });

  it('resolves the Node subpath', () => {
    const ring: UbKeyring | null = null;
    expect(ring).toBeNull();
    const resolved: ResolvedClientIp = server.resolveClientIp(
      { 'x-forwarded-for': '203.0.113.7' },
      server.CLIENT_IP_PROFILE_VERCEL
    );
    expect(resolved.ip).toBe('203.0.113.7');
    expect(typeof server.parseKeyring).toBe('function');
  });

  it('keeps both subpaths out of the root barrel', () => {
    // By file path: Jest's module map sees two packages of this name (the monolith's and the
    // tracked copy in operation-service, Deviation D2), so the bare name cannot be required here.
    const root = require(
      join(__dirname, '..', '..', '..', 'packages', 'types', 'dist', 'index.js')
    ) as Record<string, unknown>;
    expect(root['parseKeyring']).toBeUndefined();
    expect(root['UB_RULES']).toBeUndefined();
    expect(root['resolveClientIp']).toBeUndefined();
  });
});
