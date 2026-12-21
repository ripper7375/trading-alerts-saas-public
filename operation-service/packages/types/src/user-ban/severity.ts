/**
 * Severity levels and their default points (design v1.2 §8.3). Mirrors the `SignalSeverity` Prisma
 * enum (INFO, LOW, MEDIUM, HIGH, CRITICAL). The points are defaults: `SystemConfig` can override
 * them per rule (`user_ban.rule.<id>.points`).
 */

export const UB_SEVERITIES = [
  'INFO',
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
] as const;

export type UbSeverity = (typeof UB_SEVERITIES)[number];

export const DEFAULT_SEVERITY_POINTS: Readonly<Record<UbSeverity, number>> = {
  INFO: 0,
  LOW: 5,
  MEDIUM: 15,
  HIGH: 40,
  CRITICAL: 100,
};

export function isUbSeverity(value: unknown): value is UbSeverity {
  return (
    typeof value === 'string' &&
    (UB_SEVERITIES as readonly string[]).includes(value)
  );
}
