/**
 * @jest-environment node
 */

/**
 * Milestone 6c: the pure validation engine (100-point rubric, hard gates, bands), the Thai ID
 * checksum, the PDF editor flag, the form schemas and the keyed hashes.
 */

import {
  CHECK_ITEMS,
  CHECK_ITEM_IDS,
  computeValidation,
  inspectPdfEditors,
  isBillDateAcceptable,
  isValidThaiNationalId,
  phoneCountryCheck,
  thaiIdLooksWrong,
  validationTier,
  type Checklist,
  type CheckItemId,
  type CheckResult,
  type ScoringFacts,
} from '@/lib/reseller/application-scoring';
import {
  decideApplicationSchema,
  submitApplicationSchema,
  updateChecklistSchema,
  verifyPhoneSchema,
  PHONE_VERIFICATION_METHODS,
} from '@/lib/reseller/application-schemas';

jest.mock('server-only', () => ({}));

const SUBMITTED = new Date('2026-12-20T08:00:00Z');

const facts = (over: Partial<ScoringFacts> = {}): ScoringFacts => ({
  emailVerified: true,
  phoneVerified: true,
  hasIdDocument: true,
  hasBankDocument: true,
  hasProofOfAddress: true,
  utilityBillIssuedOn: new Date('2026-12-01T00:00:00Z'),
  submittedAt: SUBMITTED,
  pdpaConsentAccepted: true,
  walletValid: true,
  duplicateCollision: false,
  pdfEditorFlagged: false,
  countryConsistency: 'PASS',
  ...over,
});

/** Every admin line PASS, with the given exceptions. */
const admin = (
  over: Partial<Record<CheckItemId, CheckResult>> = {}
): Checklist => {
  const out: Checklist = {};
  for (const id of CHECK_ITEM_IDS) {
    if (CHECK_ITEMS[id].auto) continue;
    out[id] = { result: over[id] ?? 'PASS', source: 'ADMIN' };
  }
  return out;
};

describe('the 100-point rubric', () => {
  it('has exactly the workflow weights, adding up to 100', () => {
    expect(
      Object.fromEntries(
        CHECK_ITEM_IDS.map((id) => [id, CHECK_ITEMS[id].points])
      )
    ).toEqual({
      emailVerified: 5,
      phoneVerified: 8,
      messagingReply: 4,
      countryConsistency: 3,
      matchIdentity: 10,
      matchBankHolder: 8,
      matchIdBank: 8,
      matchAddressBill: 10,
      videoKyc: 4,
      bankDocReadable: 6,
      walletFormat: 4,
      noDuplicates: 10,
      fileIntegrity: 5,
      scanQuality: 5,
      channelOwnership: 5,
      channelRelevance: 5,
    });
    const total = CHECK_ITEM_IDS.reduce(
      (sum, id) => sum + CHECK_ITEMS[id].points,
      0
    );
    expect(total).toBe(100);
  });

  it('gives 100 and STRONG when everything passes', () => {
    const out = computeValidation(facts(), admin());
    expect(out.score).toBe(100);
    expect(out.tier).toBe('STRONG');
    expect(out.hardGatesPassed).toBe(true);
    expect(out.failedGates).toEqual([]);
    expect(out.pendingGates).toEqual([]);
  });

  it('scores the transliteration and landlord partials exactly (7, 5, 5, 5)', () => {
    const out = computeValidation(
      facts(),
      admin({
        matchIdentity: 'PARTIAL',
        matchBankHolder: 'PARTIAL',
        matchIdBank: 'PARTIAL',
        matchAddressBill: 'PARTIAL',
      })
    );
    expect(out.score).toBe(100 - 3 - 3 - 3 - 5);
    expect(out.hardGatesPassed).toBe(true);
    expect(out.tier).toBe('STRONG'); // 86
  });

  it('bands at exactly 85, 84, 70 and 69', () => {
    expect(validationTier(85, false)).toBe('STRONG');
    expect(validationTier(84, false)).toBe('REVIEW');
    expect(validationTier(70, false)).toBe('REVIEW');
    expect(validationTier(69, false)).toBe('HOLD');
    expect(validationTier(100, true)).toBe('BLOCKED');
  });

  it('is REVIEW between 70 and 84', () => {
    const out = computeValidation(
      facts(),
      admin({
        channelOwnership: 'FAIL',
        channelRelevance: 'FAIL',
        messagingReply: 'FAIL',
        videoKyc: 'FAIL',
      })
    );
    expect(out.score).toBe(100 - 5 - 5 - 4 - 4);
    expect(out.tier).toBe('REVIEW');
    expect(out.hardGatesPassed).toBe(true);
  });

  it('is HOLD below 70 with every gate passed', () => {
    const out = computeValidation(
      facts({ countryConsistency: 'FAIL' }),
      admin({
        countryConsistency: 'FAIL',
        messagingReply: 'FAIL',
        matchAddressBill: 'FAIL',
        videoKyc: 'FAIL',
        bankDocReadable: 'FAIL',
        scanQuality: 'FAIL',
        channelOwnership: 'FAIL',
        channelRelevance: 'FAIL',
      })
    );
    expect(out.score).toBe(58);
    expect(out.tier).toBe('HOLD');
    expect(out.hardGatesPassed).toBe(true);
  });

  it('blocks a score of 85 or more with a B<->C mismatch', () => {
    const out = computeValidation(facts(), admin({ matchIdBank: 'FAIL' }));
    expect(out.score).toBe(92);
    expect(out.tier).toBe('BLOCKED');
    expect(out.hardGatesPassed).toBe(false);
    expect(out.failedGates).toEqual(['MATCH_ID_BANK']);
  });

  it('blocks a score of 85 or more with an unverified phone', () => {
    const out = computeValidation(facts({ phoneVerified: false }), admin());
    expect(out.score).toBe(92);
    expect(out.tier).toBe('BLOCKED');
    expect(out.failedGates).toEqual(['PHONE_VERIFIED']);
  });

  it.each([
    [{ emailVerified: false }, 'EMAIL_VERIFIED'],
    [{ hasIdDocument: false }, 'ID_DOCUMENT'],
    [{ hasBankDocument: false }, 'BANK_DOCUMENT'],
    [{ hasProofOfAddress: false }, 'PROOF_OF_ADDRESS'],
    [{ pdpaConsentAccepted: false }, 'PDPA_CONSENT'],
    [{ duplicateCollision: true }, 'NO_DUPLICATE_COLLISION'],
  ] as const)('fails a hard gate for %j', (over, gate) => {
    const out = computeValidation(facts(over), admin());
    expect(out.failedGates).toContain(gate);
    expect(out.tier).toBe('BLOCKED');
  });

  it('does not let an admin override the duplicate line or an out-of-date bill', () => {
    const checklist = {
      ...admin(),
      noDuplicates: { result: 'PASS' as const, source: 'ADMIN' as const },
    };
    const dup = computeValidation(
      facts({ duplicateCollision: true }),
      checklist
    );
    expect(dup.score).toBe(90);
    const old = computeValidation(
      facts({ utilityBillIssuedOn: new Date('2026-09-01T00:00:00Z') }),
      admin()
    );
    expect(old.failedGates).toEqual(['BILL_WITHIN_90_DAYS']);
    expect(old.score).toBe(90);
  });

  it('waits for the three cross-checks before the gates pass, without calling it a failure', () => {
    const out = computeValidation(facts(), {});
    expect(out.pendingGates).toEqual([
      'MATCH_IDENTITY',
      'MATCH_BANK_HOLDER',
      'MATCH_ID_BANK',
    ]);
    expect(out.failedGates).toEqual([]);
    expect(out.hardGatesPassed).toBe(false);
    expect(out.tier).toBe('HOLD');
  });

  it('keeps a flagged PDF unscored until an admin says it is clean', () => {
    const flagged = facts({ pdfEditorFlagged: true });
    const untouched = admin();
    delete untouched.fileIntegrity;
    expect(computeValidation(flagged, untouched).score).toBe(95);
    expect(computeValidation(flagged, admin()).score).toBe(100);
    expect(computeValidation(flagged, admin()).hardGatesPassed).toBe(true);
  });
});

describe('the bill date', () => {
  it('accepts up to 90 days and one day ahead, refuses 91 and later dates', () => {
    const on = SUBMITTED;
    expect(isBillDateAcceptable(new Date('2026-09-21'), on)).toBe(true); // 90
    expect(isBillDateAcceptable(new Date('2026-09-20'), on)).toBe(false); // 91
    expect(isBillDateAcceptable(new Date('2026-12-21'), on)).toBe(true);
    expect(isBillDateAcceptable(new Date('2026-12-22'), on)).toBe(false);
  });
});

describe('the Thai national ID checksum', () => {
  // 1-1017-00203-45-? : the check digit is computed here, independently
  const base = '110170020345';
  const sum = [...base].reduce((s, d, i) => s + Number(d) * (13 - i), 0);
  const good = base + String((11 - (sum % 11)) % 10);
  const bad = base + String((Number(good[12]) + 1) % 10);

  it('accepts a valid number, also written with dashes or Thai digits', () => {
    expect(isValidThaiNationalId(good)).toBe(true);
    expect(
      isValidThaiNationalId(
        `${good[0]}-${good.slice(1, 5)}-${good.slice(5, 10)}-${good.slice(10, 12)}-${good[12]}`
      )
    ).toBe(true);
    const thai = [...good]
      .map((d) => String.fromCharCode(0x0e50 + Number(d)))
      .join('');
    expect(isValidThaiNationalId(thai)).toBe(true);
  });

  it('refuses a wrong check digit and a wrong length', () => {
    expect(isValidThaiNationalId(bad)).toBe(false);
    expect(isValidThaiNationalId('12345')).toBe(false);
  });

  it('warns only for an all-digit number of a Thai applicant', () => {
    expect(thaiIdLooksWrong('TH', bad)).toBe(true);
    expect(thaiIdLooksWrong('TH', good)).toBe(false);
    expect(thaiIdLooksWrong('TH', 'AA1234567')).toBe(false); // a passport
    expect(thaiIdLooksWrong('VN', bad)).toBe(false);
  });
});

describe('the PDF editor flag', () => {
  const pdf = (body: string): Uint8Array =>
    new Uint8Array(Buffer.from(`%PDF-1.7\n${body}\n%%EOF`, 'latin1'));
  const utf16Hex = (text: string): string =>
    `FEFF${[...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}`;

  it.each([
    ['<< /Producer (Adobe Photoshop 25.0) >>', ['Photoshop']],
    ['<< /Creator (Canva) >>', ['Canva']],
    ['<< /Producer (GIMP PDF Plugin) >>', ['GIMP']],
    ['<< /Producer (iLovePDF) >>', ['iLovePDF']],
    [`<< /Producer <${utf16Hex('Canva')}> >>`, ['Canva']],
    ['<pdf:Producer>Adobe Photoshop</pdf:Producer>', ['Photoshop']],
  ])('flags %s', (body, expected) => {
    expect(inspectPdfEditors(pdf(body))).toEqual(expected);
  });

  it('flags a UTF-16 literal string written with octal escapes', () => {
    const body = `<< /Producer (\\376\\377\\000G\\000I\\000M\\000P) >>`;
    expect(inspectPdfEditors(pdf(body))).toEqual(['GIMP']);
  });

  it('does not flag an ordinary producer, or an editor named in page text', () => {
    expect(
      inspectPdfEditors(pdf('<< /Producer (Skia/PDF m120) >>\n(Canva) Tj'))
    ).toEqual([]);
  });
});

describe('country consistency', () => {
  it('compares the dialling prefix, and is PENDING for an unlisted country', () => {
    expect(phoneCountryCheck('TH', '+66812345678')).toBe('PASS');
    expect(phoneCountryCheck('TH', '+84912345678')).toBe('FAIL');
    expect(phoneCountryCheck('IS', '+3545551234')).toBe('PENDING');
  });
});

describe('admin request schemas', () => {
  it('accepts every phone verification method, the five chat-app codes included', () => {
    for (const method of PHONE_VERIFICATION_METHODS) {
      expect(verifyPhoneSchema.safeParse({ method }).success).toBe(true);
    }
    expect(PHONE_VERIFICATION_METHODS).toEqual(
      expect.arrayContaining([
        'WHATSAPP_CODE',
        'LINE_CODE',
        'ZALO_CODE',
        'TELEGRAM_CODE',
        'MESSENGER_CODE',
      ])
    );
    expect(verifyPhoneSchema.safeParse({ method: 'EMAIL' }).success).toBe(
      false
    );
  });

  it('drops a client score, refuses automatic lines and undefined partials', () => {
    const parsed = updateChecklistSchema.parse({
      items: { videoKyc: { result: 'PASS' } },
      validationScore: 100,
      hardGatesPassed: true,
    });
    expect(Object.keys(parsed)).toEqual(['items']);
    for (const items of [
      { noDuplicates: { result: 'PASS' } },
      { phoneVerified: { result: 'PASS' } },
      { videoKyc: { result: 'PARTIAL' } },
      { nonsense: { result: 'PASS' } },
      {},
    ]) {
      expect(updateChecklistSchema.safeParse({ items }).success).toBe(false);
    }
  });

  it('needs a reason to reject', () => {
    expect(
      decideApplicationSchema.safeParse({ decision: 'REJECT' }).success
    ).toBe(false);
    expect(
      decideApplicationSchema.safeParse({
        decision: 'REJECT',
        rejectionReason: '  ',
      }).success
    ).toBe(false);
  });
});

describe('the submit schema', () => {
  const valid = {
    fullLegalName: 'Test Applicant',
    residentialAddress: '1 Test Road',
    country: 'th',
    phone: '+66 81-234-5678',
    messagingChannel: 'LINE',
    messagingHandle: 'test.handle',
    idNumber: 'AA1234567',
    socialChannelUrls: ['https://example.com/@test'],
    registeredTronWallet: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', // a real address (checksum is checked)
    bankName: 'Test Bank',
    bankBranch: '001',
    bankAccountHolder: 'Test Applicant',
    bankAccountNumber: '123-4-56789-0',
    idUploadId: '11111111-1111-4111-8111-111111111111',
    bankUploadId: '22222222-2222-4222-8222-222222222222',
    poaUploadId: '33333333-3333-4333-8333-333333333333',
    utilityBillIssuedOn: '2026-12-01',
    pdpaConsentAccepted: true,
  };

  it('normalises the phone and country, and drops contactEmail and figures', () => {
    const parsed = submitApplicationSchema.parse({
      ...valid,
      contactEmail: 'attacker@example.com',
      validationScore: 100,
      status: 'APPROVED',
    });
    expect(parsed.phone).toBe('+66812345678');
    expect(parsed.country).toBe('TH');
    expect(parsed.publicDirectoryConsent).toBe(false);
    for (const key of ['contactEmail', 'validationScore', 'status']) {
      expect(parsed).not.toHaveProperty(key);
    }
  });

  it.each([
    { phone: '0812345678' },
    { registeredTronWallet: 'TRC20' },
    { pdpaConsentAccepted: false },
    { socialChannelUrls: ['http://example.com'] },
    { socialChannelUrls: [] },
    { messagingChannel: 'WECHAT' },
    { utilityBillIssuedOn: '2026-02-31' },
    { secondaryMessagingChannel: 'ZALO' },
  ])('refuses %j', (over) => {
    expect(
      submitApplicationSchema.safeParse({ ...valid, ...over }).success
    ).toBe(false);
  });
});

describe('keyed hashes and codes', () => {
  const load = () =>
    require('@/lib/reseller/application-crypto') as typeof import('@/lib/reseller/application-crypto');

  afterEach(() => {
    delete process.env['RESELLER_KYC_HMAC_KEY'];
  });

  it('refuses to hash without a key, or with a short one', () => {
    const { idNumberHmac, KycHmacKeyError } = load();
    delete process.env['RESELLER_KYC_HMAC_KEY'];
    expect(() => idNumberHmac('AA1234567')).toThrow(KycHmacKeyError);
    process.env['RESELLER_KYC_HMAC_KEY'] = 'short';
    expect(() => idNumberHmac('AA1234567')).toThrow(KycHmacKeyError);
  });

  it('depends on the pepper, ignores spacing and case, and is not a bare SHA-256', () => {
    const { idNumberHmac, bankAccountHmac } = load();
    process.env['RESELLER_KYC_HMAC_KEY'] = 'a'.repeat(32);
    const one = idNumberHmac('aa-123 4567');
    expect(one).toBe(idNumberHmac('AA1234567'));
    expect(bankAccountHmac('th', 'Test Bank', '123-4-56789')).toBe(
      bankAccountHmac('TH', 'TEST  BANK.', '123456789')
    );
    const { createHash } = require('crypto');
    expect(one).not.toBe(
      createHash('sha256').update('AA1234567').digest('hex')
    );
    process.env['RESELLER_KYC_HMAC_KEY'] = 'b'.repeat(32);
    expect(idNumberHmac('AA1234567')).not.toBe(one);
  });

  it('draws DT-KYC-XXXX without 0, O, 1, I or L', () => {
    const { generatePhoneVerificationCode } = load();
    for (let i = 0; i < 500; i += 1) {
      expect(generatePhoneVerificationCode()).toMatch(
        /^DT-KYC-[2-9A-HJKMNP-Z]{4}$/
      );
    }
  });
});
