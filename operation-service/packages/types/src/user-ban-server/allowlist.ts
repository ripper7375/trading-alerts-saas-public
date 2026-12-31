/**
 * The allow-list of the user-ban system (design v1.2 §8.6) as an emitter reads it: account ids,
 * device ids and address ranges, each until its own date. Node only: it uses `node:net`.
 */

// TypeScript 6 includes no @types package on its own: this subpath needs Node's types.
/// <reference types="node" />

import { BlockList, isIP } from 'node:net';

export interface UbAllowlistEntry {
  readonly kind: 'user' | 'device' | 'cidr';
  readonly value: string;
  readonly expiresAt: string;
}

export interface UbAllowlistSubject {
  readonly userId: string;
  readonly deviceId: string | null | undefined;
  readonly ip: string | null | undefined;
}

/** Whether `ip` lies in `range` (`a.b.c.d/n`, or one address). False for anything unreadable. */
function inRange(ip: string, range: string): boolean {
  const [address = '', prefix] = range.split('/');
  const family = isIP(address);
  if (family === 0 || isIP(ip) !== family) return false;
  const type = family === 4 ? 'ipv4' : 'ipv6';
  const list = new BlockList();
  try {
    if (prefix === undefined) list.addAddress(address, type);
    else list.addSubnet(address, Number(prefix), type);
  } catch {
    return false;
  }
  return list.check(ip, type);
}

export function isUbAllowlisted(
  entries: readonly UbAllowlistEntry[],
  subject: UbAllowlistSubject,
  now: number = Date.now()
): boolean {
  return entries.some((entry) => {
    if (!(Date.parse(entry.expiresAt) > now)) return false;
    if (entry.kind === 'user') return entry.value === subject.userId;
    if (entry.kind === 'device') return entry.value === subject.deviceId;
    return Boolean(subject.ip) && inRange(subject.ip!, entry.value);
  });
}
