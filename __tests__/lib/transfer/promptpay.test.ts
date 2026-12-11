/**
 * @jest-environment node
 */

/**
 * WP-B2: the PromptPay (Thai QR Payment, EMVCo merchant-presented) payload.
 *
 * The CRC is checked against the published CRC-16/CCITT-FALSE vector
 * ("123456789" -> 29B1). The payload is checked field by field with an
 * independent TLV parser and its own CRC check. A bank-app scan by Davin is
 * still required before real use: no unit test can prove a bank accepts it.
 */

import {
  buildPromptPayPayload,
  crc16,
  parseTlv,
} from '@/lib/transfer/promptpay';

function fields(payload: string): Map<string, string> {
  return new Map(parseTlv(payload).map((f) => [f.tag, f.value]));
}

describe('crc16 (CCITT-FALSE: poly 0x1021, init 0xFFFF)', () => {
  it('matches the published check vector', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('is four upper-case hex digits, zero padded', () => {
    expect(crc16('')).toBe('FFFF');
    expect(crc16('a')).toMatch(/^[0-9A-F]{4}$/);
  });
});

describe('parseTlv', () => {
  it('reads tag, two-digit length and value', () => {
    expect(parseTlv('000201' + '5303764')).toEqual([
      { tag: '00', value: '01' },
      { tag: '53', value: '764' },
    ]);
  });

  it('refuses a length that runs past the end', () => {
    expect(() => parseTlv('0005AB')).toThrow(/length/i);
  });
});

describe('buildPromptPayPayload', () => {
  const phone = '0812345678';

  it('ends with a CRC that matches the rest of the payload', () => {
    const payload = buildPromptPayPayload({ target: phone, amountThb: 1500 });
    const body = payload.slice(0, -4);
    expect(body.endsWith('6304')).toBe(true);
    expect(payload.slice(-4)).toBe(crc16(body));
  });

  it('is a dynamic QR (11 static, 12 dynamic) when it carries an amount', () => {
    const f = fields(buildPromptPayPayload({ target: phone, amountThb: 1500 }));
    expect(f.get('00')).toBe('01');
    expect(f.get('01')).toBe('12');
  });

  it('carries Thailand, baht and the amount with two decimals', () => {
    const f = fields(buildPromptPayPayload({ target: phone, amountThb: 1500 }));
    expect(f.get('58')).toBe('TH');
    expect(f.get('53')).toBe('764');
    expect(f.get('54')).toBe('1500.00');
  });

  it('names the PromptPay application and a phone number in 0066 form', () => {
    const f = fields(buildPromptPayPayload({ target: phone, amountThb: 1 }));
    const merchant = new Map(
      parseTlv(f.get('29')!).map((x) => [x.tag, x.value])
    );
    expect(merchant.get('00')).toBe('A000000677010111');
    expect(merchant.get('01')).toBe('0066812345678');
  });

  it('accepts +66 and spaces or dashes in a phone number', () => {
    const a = buildPromptPayPayload({
      target: '+66 81-234-5678',
      amountThb: 1,
    });
    const b = buildPromptPayPayload({ target: phone, amountThb: 1 });
    expect(a).toBe(b);
  });

  it('uses sub-tag 02 for a 13-digit national or tax id', () => {
    const f = fields(
      buildPromptPayPayload({ target: '0105551234567', amountThb: 1 })
    );
    const merchant = new Map(
      parseTlv(f.get('29')!).map((x) => [x.tag, x.value])
    );
    expect(merchant.get('02')).toBe('0105551234567');
    expect(merchant.has('01')).toBe(false);
  });

  it('uses sub-tag 03 for a 15-digit e-wallet id', () => {
    const f = fields(
      buildPromptPayPayload({ target: '004999000123456', amountThb: 1 })
    );
    const merchant = new Map(
      parseTlv(f.get('29')!).map((x) => [x.tag, x.value])
    );
    expect(merchant.get('03')).toBe('004999000123456');
  });

  it('without an amount it is a static QR with no amount field', () => {
    const f = fields(buildPromptPayPayload({ target: phone }));
    expect(f.get('01')).toBe('11');
    expect(f.has('54')).toBe(false);
  });

  it.each([
    ['a non-integer-satang amount', 10.005],
    ['zero', 0],
    ['a negative amount', -5],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['more than the field allows', 1e10],
  ])('refuses %s', (_label, amountThb) => {
    expect(() => buildPromptPayPayload({ target: phone, amountThb })).toThrow(
      /amount/i
    );
  });

  it.each(['', '123', '08123456789', 'abcdefghij', '12345678901234'])(
    'refuses the target %p',
    (target) => {
      expect(() => buildPromptPayPayload({ target, amountThb: 1 })).toThrow(
        /target/i
      );
    }
  );

  it('writes the tags in ascending order with the CRC (63) last, as EMVCo asks', () => {
    for (const amountThb of [undefined, 99.5]) {
      const tags = parseTlv(
        buildPromptPayPayload({ target: phone, amountThb })
      ).map((f) => f.tag);
      expect(tags).toEqual([...tags].sort());
      expect(tags[tags.length - 1]).toBe('63');
    }
  });

  it('formats whole and half baht amounts exactly', () => {
    const f = fields(
      buildPromptPayPayload({ target: phone, amountThb: 1234.5 })
    );
    expect(f.get('54')).toBe('1234.50');
  });
});
