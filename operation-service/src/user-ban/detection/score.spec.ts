/** The score arithmetic (design v1.2 §8.4, order UB-6a). */

import {
  attemptSeverity,
  attemptWindowMs,
  computeScore,
  countsAttempts,
  countsFields,
  countsObjects,
  fieldSeverity,
  objectSeverity,
  routeSeverity,
  severityPoints,
  verdictOf,
  type ScoreEvent,
} from './score';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-31T12:00:00.000Z');

let n = 0;
function hit(
  points: number,
  agoMs = 0,
  ruleId: ScoreEvent['ruleId'] = 'UB-AUTHZ-001'
): ScoreEvent {
  n += 1;
  return { id: `e${n}`, ruleId, points, at: NOW - agoMs };
}

describe('computeScore', () => {
  it('counts one event at full value and half of it after the half-life', () => {
    expect(computeScore([hit(40)], NOW, 6).score).toBeCloseTo(40);
    expect(computeScore([hit(40, 6 * HOUR)], NOW, 6).score).toBeCloseTo(20);
  });

  it('drops events older than 48 hours', () => {
    expect(computeScore([hit(100, 49 * HOUR)], NOW, 6).score).toBe(0);
  });

  it('caps a rule at three times its highest single event', () => {
    const low = Array.from({ length: 10 }, () => hit(5));
    expect(computeScore(low, NOW, 6).score).toBeCloseTo(15);
  });

  it('raises the cap when the rule escalates, and reaches the watch score at the third route', () => {
    const events = [hit(5), hit(5), hit(40)];
    expect(computeScore(events, NOW, 6).score).toBeCloseTo(50);

    const flood = [...events, ...Array.from({ length: 6 }, () => hit(40))];
    expect(computeScore(flood, NOW, 6).score).toBeCloseTo(120);
    expect(computeScore([...flood, hit(100)], NOW, 6).score).toBeCloseTo(220);
  });

  it('frees the cap once earlier events are more than 24 hours old', () => {
    const old = [hit(5, 25 * HOUR), hit(5, 25 * HOUR), hit(5, 25 * HOUR)];
    const fresh = hit(5);
    const result = computeScore([...old, fresh], NOW, 6);
    expect(result.awarded.get(fresh.id)).toBe(5);
  });

  it('says what each event added', () => {
    const events = [hit(5), hit(5), hit(5), hit(5)];
    const { awarded } = computeScore(events, NOW, 6);
    expect(events.map((e) => awarded.get(e.id))).toEqual([5, 5, 5, 0]);
  });

  it('counts an id once, so a redelivered signal adds nothing', () => {
    const event = hit(40);
    expect(computeScore([event, { ...event }], NOW, 6).score).toBeCloseTo(40);
  });

  it('counts the families that added points', () => {
    const one = computeScore([hit(40), hit(40)], NOW, 6);
    expect(one.families).toBe(1);
    const two = computeScore([hit(40), hit(40, 0, 'UB-INJ-001')], NOW, 6);
    expect(two.families).toBe(2);
  });
});

describe('the escalation of admin-route probing (UB-AUTHZ-001)', () => {
  it.each([
    [1, 'LOW'],
    [2, 'LOW'],
    [3, 'HIGH'],
    [7, 'HIGH'],
    [8, 'CRITICAL'],
    [20, 'CRITICAL'],
  ] as const)('%i distinct routes in 10 minutes is %s', (routes, severity) => {
    expect(routeSeverity(routes)).toBe(severity);
  });

  it('takes the configured points for the base event only', () => {
    expect(severityPoints('LOW', 'LOW', 7)).toBe(7);
    expect(severityPoints('HIGH', 'LOW', 7)).toBe(40);
    expect(severityPoints('CRITICAL', 'LOW', 7)).toBe(100);
  });
});

describe('verdictOf', () => {
  const thresholds = { watch: 50, ban: 100, familyMin: 2 };

  it('would ban on any CRITICAL event that added points', () => {
    expect(
      verdictOf({ severity: 'CRITICAL', score: 100, families: 1 }, thresholds)
    ).toBe('would_ban');
  });

  it('needs two families for a ban by score', () => {
    expect(
      verdictOf({ severity: 'HIGH', score: 130, families: 1 }, thresholds)
    ).toBe('watch');
    expect(
      verdictOf({ severity: 'HIGH', score: 130, families: 2 }, thresholds)
    ).toBe('would_ban');
  });

  it('compares whole points, so a little decay does not undo a threshold', () => {
    expect(
      verdictOf({ severity: 'HIGH', score: 49.8, families: 1 }, thresholds)
    ).toBe('watch');
  });

  it('puts a score at or above the watch threshold on the watchlist', () => {
    expect(
      verdictOf({ severity: 'HIGH', score: 50, families: 1 }, thresholds)
    ).toBe('watch');
    expect(
      verdictOf({ severity: 'LOW', score: 15, families: 1 }, thresholds)
    ).toBe('none');
  });
});

describe('rules that wait for a number of tries (order UB-6c1)', () => {
  it('are the two guessing rules and no other', () => {
    expect(countsAttempts('UB-AUTH-001')).toBe(true);
    expect(countsAttempts('UB-CODE-001')).toBe(true);
    expect(countsAttempts('UB-AUTHZ-001')).toBe(false);
    expect(countsAttempts('UB-INJ-001')).toBe(false);
    expect(countsAttempts('UB-UPL-001')).toBe(false);
  });

  it.each([
    [1, null],
    [7, null],
    [8, 'HIGH'],
    [500, 'HIGH'],
  ])('UB-AUTH-001 at %i tries is %s', (tries, severity) => {
    expect(attemptSeverity('UB-AUTH-001', tries)).toBe(severity);
  });

  it.each([
    [24, null],
    [25, 'MEDIUM'],
    [59, 'MEDIUM'],
    [60, 'HIGH'],
  ])('UB-CODE-001 at %i tries is %s', (tries, severity) => {
    expect(attemptSeverity('UB-CODE-001', tries)).toBe(severity);
  });
});

describe('the rules that count different things (orders UB-6c2, UB-7c1)', () => {
  it('are cross-account access and unknown addresses, and no other', () => {
    expect(countsObjects('UB-AUTHZ-002')).toBe(true);
    expect(countsObjects('UB-REC-001')).toBe(true);
    expect(countsObjects('UB-AUTHZ-001')).toBe(false);
    expect(countsObjects('UB-AUTH-001')).toBe(false);
    expect(countsObjects('UB-HP-001')).toBe(false);
    expect(countsAttempts('UB-AUTHZ-002')).toBe(false);
    expect(countsAttempts('UB-REC-001')).toBe(false);
  });

  it.each([
    [1, null],
    [14, null],
    [15, 'HIGH'],
    [39, 'HIGH'],
    [40, 'CRITICAL'],
    [500, 'CRITICAL'],
  ])('%i different objects is %s', (objects, severity) => {
    expect(objectSeverity('UB-AUTHZ-002', objects)).toBe(severity);
  });

  it.each([
    [1, null],
    [11, null],
    [12, 'MEDIUM'],
    [29, 'MEDIUM'],
    [30, 'HIGH'],
    [500, 'HIGH'],
  ])('%i different unknown addresses is %s', (addresses, severity) => {
    expect(objectSeverity('UB-REC-001', addresses)).toBe(severity);
  });
});

describe('requests refused for their rate (order UB-6d1)', () => {
  it.each([
    [1, null],
    [59, null],
    [60, 'MEDIUM'],
    [500, 'MEDIUM'],
  ])('UB-API-001 at %i refusals is %s', (refusals, severity) => {
    expect(countsAttempts('UB-API-001')).toBe(true);
    expect(attemptSeverity('UB-API-001', refusals)).toBe(severity);
  });

  it('is counted over 5 minutes, the other counted rules over 10', () => {
    expect(attemptWindowMs('UB-API-001')).toBe(5 * 60_000);
    expect(attemptWindowMs('UB-AUTH-001')).toBe(10 * 60_000);
    expect(attemptWindowMs('UB-UPL-002')).toBe(10 * 60_000);
  });
});

describe('requests whose body does not parse (order UB-7c3a)', () => {
  it.each([
    [1, null],
    [19, null],
    [20, 'MEDIUM'],
    [500, 'MEDIUM'],
  ])('UB-API-002 at %i of them is %s', (requests, severity) => {
    expect(countsAttempts('UB-API-002')).toBe(true);
    expect(attemptSeverity('UB-API-002', requests)).toBe(severity);
  });

  it('is counted over 10 minutes', () => {
    expect(attemptWindowMs('UB-API-002')).toBe(10 * 60_000);
  });
});

describe('the fields one value was sent in (UB-INJ-006)', () => {
  it('is counted for that rule alone', () => {
    expect(countsFields('UB-INJ-006')).toBe(true);
    expect(countsFields('UB-INJ-002')).toBe(false);
  });

  it('is CRITICAL from the second field', () => {
    expect(fieldSeverity('UB-INJ-006', 1, 'HIGH')).toBe('HIGH');
    expect(fieldSeverity('UB-INJ-006', 2, 'HIGH')).toBe('CRITICAL');
    expect(fieldSeverity('UB-INJ-001', 5, 'HIGH')).toBe('HIGH');
  });
});
