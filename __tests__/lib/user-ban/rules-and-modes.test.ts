/**
 * UB-1b: rule catalog, severity points, modes and error codes
 * (`@trading-alerts/types/user-ban`, design v1.2 §8.3, §8.7, §14.4).
 */

import {
  DEFAULT_SEVERITY_POINTS,
  DEFAULT_UB_MODE,
  UB_ERROR_CODES,
  UB_ERROR_HTTP_STATUS,
  UB_FAMILIES,
  UB_MODES,
  UB_RULES,
  UB_RULE_IDS,
  UB_SEVERITIES,
  familyOfRule,
  getUbRule,
  isUbErrorCode,
  isUbMode,
  isUbRuleId,
  isUbSeverity,
  modeEnforcesCritical,
  modeEnforcesScore,
  modeRunsDetection,
  parseUbMode,
} from '../../../packages/types/src/user-ban';

describe('severity points', () => {
  it('uses the design defaults: INFO 0, LOW 5, MEDIUM 15, HIGH 40, CRITICAL 100', () => {
    expect(DEFAULT_SEVERITY_POINTS).toEqual({
      INFO: 0,
      LOW: 5,
      MEDIUM: 15,
      HIGH: 40,
      CRITICAL: 100,
    });
    expect([...UB_SEVERITIES]).toEqual([
      'INFO',
      'LOW',
      'MEDIUM',
      'HIGH',
      'CRITICAL',
    ]);
  });

  it('recognises severities', () => {
    expect(isUbSeverity('HIGH')).toBe(true);
    expect(isUbSeverity('high')).toBe(false);
    expect(isUbSeverity(5)).toBe(false);
  });
});

describe('rule catalog', () => {
  it('holds the 25 rules of design §8.3, each once', () => {
    expect(UB_RULES).toHaveLength(25);
    expect(new Set(UB_RULE_IDS).size).toBe(25);
  });

  it('names every rule UB-<FAMILY>-<NNN> with a known family', () => {
    for (const rule of UB_RULES) {
      const match = /^UB-([A-Z]+)-(\d{3})$/.exec(rule.id);
      expect(match).not.toBeNull();
      expect(match?.[1]).toBe(rule.family);
      expect(UB_FAMILIES).toContain(rule.family);
    }
  });

  it('uses every family at least once and no family outside the list', () => {
    const used = new Set(UB_RULES.map((r) => r.family));
    expect([...used].sort()).toEqual([...UB_FAMILIES].sort());
  });

  it('derives default points from the severity', () => {
    for (const rule of UB_RULES) {
      expect(rule.points).toBe(DEFAULT_SEVERITY_POINTS[rule.severity]);
    }
  });

  it.each([
    ['UB-INJ-001', 'HIGH', 40],
    ['UB-INJ-003', 'MEDIUM', 15],
    ['UB-AUTHZ-001', 'LOW', 5],
    ['UB-HP-001', 'CRITICAL', 100],
    ['UB-API-001', 'MEDIUM', 15],
    ['UB-AUTH-003', 'INFO', 0],
  ] as const)('%s is %s (%i points)', (id, severity, points) => {
    expect(getUbRule(id).severity).toBe(severity);
    expect(getUbRule(id).points).toBe(points);
  });

  it('marks the rules that never score a user', () => {
    const unscored = UB_RULES.filter((r) => !r.scored)
      .map((r) => r.id)
      .sort();
    expect(unscored).toEqual([
      'UB-API-005',
      'UB-AUTH-003',
      'UB-AUTHZ-004',
      'UB-HP-002',
    ]);
    for (const rule of UB_RULES.filter((r) => !r.scored)) {
      expect(rule.points).toBe(0);
    }
  });

  it('marks the capped rules that cannot ban alone', () => {
    const capped = UB_RULES.filter((r) => r.cappedOnly)
      .map((r) => r.id)
      .sort();
    expect(capped).toEqual(['UB-API-001', 'UB-API-002', 'UB-UPL-002']);
  });

  it('keeps the attribution classes of the design', () => {
    expect(getUbRule('UB-INJ-007').attribution).toBe('tool_marker');
    expect(getUbRule('UB-HP-002').attribution).toBe('anonymous_only');
    for (const rule of UB_RULES) {
      if (rule.id !== 'UB-INJ-007' && rule.id !== 'UB-HP-002') {
        expect(rule.attribution).toBe('gated');
      }
    }
  });

  it('records escalations that only raise severity', () => {
    const order = UB_SEVERITIES as readonly string[];
    for (const rule of UB_RULES) {
      for (const escalation of rule.escalations) {
        expect(order.indexOf(escalation.severity)).toBeGreaterThan(
          order.indexOf(rule.severity)
        );
        expect(escalation.when.length).toBeGreaterThan(0);
      }
    }
  });

  it('knows which ids exist', () => {
    expect(isUbRuleId('UB-INJ-001')).toBe(true);
    expect(isUbRuleId('UB-INJ-008')).toBe(false);
    expect(isUbRuleId('ub-inj-001')).toBe(false);
    expect(isUbRuleId(undefined)).toBe(false);
    expect(familyOfRule('UB-AUTHZ-003')).toBe('AUTHZ');
  });
});

describe('modes', () => {
  it('lists the four modes, off first', () => {
    expect([...UB_MODES]).toEqual([
      'off',
      'shadow',
      'enforce_critical',
      'enforce',
    ]);
    expect(DEFAULT_UB_MODE).toBe('off');
  });

  it('treats a missing or unreadable mode as off', () => {
    expect(parseUbMode(undefined)).toBe('off');
    expect(parseUbMode(null)).toBe('off');
    expect(parseUbMode('')).toBe('off');
    expect(parseUbMode('ENFORCE')).toBe('off');
    expect(parseUbMode('enforce ')).toBe('off');
    expect(parseUbMode(1)).toBe('off');
    expect(parseUbMode('shadow')).toBe('shadow');
    expect(isUbMode('enforce_critical')).toBe(true);
  });

  it('runs detection in every mode but off, and enforces by mode', () => {
    expect(UB_MODES.map(modeRunsDetection)).toEqual([false, true, true, true]);
    expect(UB_MODES.map(modeEnforcesCritical)).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect(UB_MODES.map(modeEnforcesScore)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });
});

describe('error codes', () => {
  it('lists the eight codes of design §14.4', () => {
    expect([...UB_ERROR_CODES].sort()).toEqual(
      [
        'ACCOUNT_BANNED',
        'ACCOUNT_TERMINATED',
        'APPEAL_ALREADY_FILED',
        'APPEAL_INVALID',
        'APPEAL_RATE_LIMITED',
        'CASE_VERSION_CONFLICT',
        'SIGNUP_BLOCKED',
        'STEP_UP_REQUIRED',
      ].sort()
    );
  });

  it('gives each code an HTTP status and keeps the 409 the design fixes', () => {
    for (const code of UB_ERROR_CODES) {
      expect(UB_ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(UB_ERROR_HTTP_STATUS[code]).toBeLessThan(500);
    }
    expect(UB_ERROR_HTTP_STATUS.CASE_VERSION_CONFLICT).toBe(409);
  });

  it('recognises codes', () => {
    expect(isUbErrorCode('ACCOUNT_BANNED')).toBe(true);
    expect(isUbErrorCode('ACCOUNT_DEACTIVATED')).toBe(false);
  });
});
