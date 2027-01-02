/**
 * @jest-environment node
 *
 * UB-7c2: an object shaped like a database filter, where a value was expected (UB-INJ-002).
 */

import { operatorObject } from '@/lib/security/user-ban/payload-fields';

describe('an object made of operator keys', () => {
  it.each<[string, unknown, string, string[]]>([
    ['as a field', { email: { contains: 'a' } }, 'body.email', ['contains']],
    ['deeper down', { a: { b: { not: null } } }, 'body.a.b', ['not']],
    ['as an array item', { ids: [1, { in: [2] }] }, 'body.ids[1]', ['in']],
    ['in a list that is the body', [{ gt: 0 }], 'body[0]', ['gt']],
    [
      'with the words that come beside an operator',
      { q: { contains: 'a', mode: 'insensitive' } },
      'body.q',
      ['contains', 'mode'],
    ],
    [
      'with a path beside an operator',
      { q: { path: ['a'], equals: 1 } },
      'body.q',
      ['path', 'equals'],
    ],
    ['with a logical key', { where: { OR: [] } }, 'body.where', ['OR']],
  ])('is found %s', (_, body, field, operators) => {
    expect(operatorObject(body)).toEqual({ field, operators });
  });

  it.each([
    ['notIn'],
    ['startsWith'],
    ['endsWith'],
    ['gte'],
    ['lt'],
    ['lte'],
    ['AND'],
  ])('knows %s', (key) => {
    expect(operatorObject({ f: { [key]: 1 } })).toEqual({
      field: 'body.f',
      operators: [key],
    });
  });

  it.each(['OR', 'AND', 'NOT'])(
    'reports %s at the top of the body, whatever else is there',
    (key) => {
      expect(operatorObject({ name: 'x', [key]: [] })).toEqual({
        field: 'body',
        operators: [key],
      });
    }
  );

  it.each<[string, unknown]>([
    ['other words at the top of a body', { in: 1, not: 2, contains: 'x' }],
    ['a drawing with a path', { style: { path: [[1, 2]] } }],
    ['a mode alone', { view: { mode: 'dark' } }],
    ['a path and a mode', { q: { path: [], mode: 'x' } }],
    ['an operator among other keys', { style: { gt: 1, lineWidth: 2 } }],
    ['an empty object', { a: {} }],
    ['the logical key NOT below the top', { a: { NOT: {} } }],
    ['another spelling', { a: { Contains: 'x', IN: 1 } }],
    ['operator words as values', { a: 'contains', b: ['in', 'not'] }],
    ['an ordinary alert', { symbol: 'XAUUSD', price: 2400, isActive: true }],
    ['a text', 'in'],
    ['nothing', null],
    ['no body', undefined],
  ])('is not seen in %s', (_, body) => {
    expect(operatorObject(body)).toBeNull();
  });

  it.each<[string, unknown]>([
    ['a password', { password: { not: 'given' } }],
    ['payment details', { paymentDetails: { a: [{ contains: 'x' }] } }],
  ])('is not looked for in %s', (_, body) => {
    expect(operatorObject(body)).toBeNull();
  });

  it('is still found beside a sensitive field', () => {
    expect(
      operatorObject({ password: { not: 'x' }, email: { not: 'x' } })
    ).toEqual({ field: 'body.email', operators: ['not'] });
  });

  it('gives the first in the order of the body', () => {
    expect(operatorObject({ a: { in: [] }, b: { gt: 1 } })?.field).toBe(
      'body.a'
    );
  });

  it('reads nesting as deep as a body can hold', () => {
    let body: unknown = { gt: 1 };
    for (let i = 0; i < 30_000; i += 1) body = [body];

    expect(operatorObject(body)?.operators).toEqual(['gt']);
  });
});
