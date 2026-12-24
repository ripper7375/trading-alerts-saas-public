/**
 * @jest-environment node
 */
/**
 * lib/reseller/agreement-docx.ts — the dependency-free `.docx` ZIP/XML auto-fill, against the REAL
 * bundled v3.1 and v3.3 EN / TH templates (lib/reseller/templates/).
 */

import fs from 'fs';
import path from 'path';

import {
  AGREEMENT_PLACEHOLDERS,
  AGREEMENT_TEMPLATE_FILES,
  assertNoPlaceholders,
  buildAgreementValues,
  coalesceSplitTokens,
  crc32,
  escapeXml,
  fillAgreementDocx,
  fillXmlPart,
  generateDraftAgreement,
  listPlaceholders,
  loadAgreementTemplate,
  readZip,
  writeZip,
  type AgreementValues,
  type TemplatedAgreementVersion,
  type ZipEntry,
} from '@/lib/reseller/agreement-docx';
import { ACTIVATION_HOUR_ICT, CUTOFF_HOUR_ICT } from '@/lib/reseller/cutoff';
import {
  DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
  computeScheduleASha256,
  type AgreementLanguage,
  type ScheduleATerms,
} from '@/lib/reseller/agreement-template';

// Fixture figures only; real ones come from the contract row.
const venue = `Courts of Bangkok & "Sons" <Ltd> 'x'`;

function termsOf(language: AgreementLanguage): ScheduleATerms {
  return {
    agreementTemplateVersion: DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
    agreementLanguage: language,
    pricingMode: 'CONTRACT_LOCKED',
    startDate: new Date('2027-01-01T00:00:00.000Z'),
    endDate: new Date('2027-12-31T00:00:00.000Z'),
    wholesalePriceUsd: '8.5',
    retailPriceUsd: 20,
    codeDurationDays: 30,
    initialBatchSize: 10,
    maxUnpaidCodes: 12,
    pendingCodeTtlDays: 90,
    remittanceSlaHours: 48,
    viewBonusRatePer1kUsd: '1.5',
    viewBonusCapUsd: 30,
    viewBonusWindowDays: 31,
    minGeoSharePct: 55.25,
    eligibleCountries: ['TH', 'MY', 'VN', 'my'],
    governingJurisdiction: 'Wyoming, USA',
    localCourtVenue: venue,
  };
}

/** The same figures as a v3.3 contract, with the View Bonus v2 terms. */
function v33TermsOf(language: AgreementLanguage): ScheduleATerms {
  return {
    ...termsOf(language),
    agreementTemplateVersion: 'v3.3',
    allowedPlatforms: ['TIKTOK', 'FACEBOOK_REELS', 'X'],
    bonusGeoMode: 'VIEWS_AND_GEO',
    bonusGeoPlatforms: ['TIKTOK'],
    viewBonusGraceDays: 9,
    maxBonusVideosPerContract: null,
    bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH',
    bonusEvidenceMode: 'VIDEO_RECORDING',
    bonusMinPayoutUsd: '15',
  };
}

/**
 * Remove every match of `re` until none is left. One pass can splice a new match together
 * (`<!<!-- x -->-- y -->` leaves `<!-- y -->` behind), which is what CodeQL's "incomplete
 * multi-character sanitization" rule flags.
 */
function stripUntilStable(input: string, re: RegExp): string {
  let out = input;
  for (;;) {
    const next = out.replace(re, '');
    if (next === out) return out;
    out = next;
  }
}

/** The words of a piece of a template, without its markup. */
const withoutTags = (xml: string): string => stripUntilStable(xml, /<[^>]+>/g);

const textOfEntry = (e: ZipEntry): string =>
  withoutTags(e.data.toString('utf8'));

/** A small stack-based XML well-formedness check (no parser dependency). */
function assertWellFormed(xml: string): void {
  const stack: string[] = [];
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  const body = stripUntilStable(
    stripUntilStable(xml, /<\?[\s\S]*?\?>/g),
    /<!--[\s\S]*?-->/g
  );
  let last = 0;
  for (const m of body.matchAll(re)) {
    // text between tags may not hold a bare '<'
    const between = body.slice(last, m.index);
    expect(between).not.toContain('<');
    last = (m.index ?? 0) + m[0].length;
    if (m[1]) expect(stack.pop()).toBe(m[2]);
    else if (!m[4]) stack.push(m[2] as string);
  }
  expect(stack).toEqual([]);
  // no unescaped ampersand in text
  expect(
    body.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, '')
  ).not.toMatch(/&/);
}

const nameOf = (e: ZipEntry): string => e.name;

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
    expect(crc32(Buffer.alloc(0))).toBe(0);
  });
});

describe('readZip / writeZip', () => {
  it('round-trips Deflate and Stored entries, an empty file and a Thai name', () => {
    const entries: ZipEntry[] = [
      { name: '[Content_Types].xml', data: Buffer.from('<a>'.repeat(500)) },
      { name: 'media/random.bin', data: Buffer.from([1, 2, 3, 250, 17, 99]) },
      { name: 'empty.txt', data: Buffer.alloc(0) },
      { name: 'word/สัญญา.xml', data: Buffer.from('สัญญา', 'utf8') },
    ];
    const zip = writeZip(entries);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const back = readZip(zip);
    expect(back.map(nameOf)).toEqual(entries.map(nameOf));
    back.forEach((e, i) =>
      expect(Buffer.compare(e.data, (entries[i] as ZipEntry).data)).toBe(0)
    );
  });

  it('is deterministic', () => {
    const entries = [
      { name: 'a.xml', data: Buffer.from('<a>x</a>'.repeat(50)) },
    ];
    expect(Buffer.compare(writeZip(entries), writeZip(entries))).toBe(0);
  });

  it('refuses a corrupted entry (bad checksum) and a non-ZIP', () => {
    const zip = writeZip([
      { name: 'x.txt', data: Buffer.from('hello hello hello hello') },
    ]);
    // flip a byte of the stored body (name "x.txt" ends at 30 + 5)
    const damaged = Buffer.from(zip);
    damaged[40] = (damaged[40] as number) ^ 0xff;
    expect(() => readZip(damaged)).toThrow();
    expect(() =>
      readZip(Buffer.from('not a zip at all, not even close'))
    ).toThrow(/Not a ZIP/);
  });
});

describe('escapeXml', () => {
  it('escapes & < > " \' and refuses control characters', () => {
    expect(escapeXml(`a&b<c>d"e'f`)).toBe('a&amp;b&lt;c&gt;d&quot;e&apos;f');
    expect(() => escapeXml('bad\u0001')).toThrow(/control/);
  });
});

describe('buildAgreementValues', () => {
  it('derives the 18 values from the canonical Schedule A', () => {
    const terms = termsOf('EN');
    const v = buildAgreementValues('DT-2027-001', terms);
    expect(Object.keys(v).sort()).toEqual(
      [...AGREEMENT_PLACEHOLDERS['v3.1']].sort()
    );
    expect(v).toEqual({
      contractNumber: 'DT-2027-001',
      scheduleASha256: computeScheduleASha256(terms),
      startDate: '2027-01-01',
      endDate: '2027-12-31',
      wholesalePriceUsd: '8.50',
      retailPriceUsd: '20.00',
      codeDurationDays: '30',
      initialBatchSize: '10',
      maxUnpaidCodes: '12',
      pendingCodeTtlDays: '90',
      remittanceSlaHours: '48',
      viewBonusRatePer1kUsd: '1.50',
      viewBonusCapUsd: '30.00',
      viewBonusWindowDays: '31',
      minGeoSharePct: '55.25',
      eligibleCountries: 'MY, TH, VN',
      governingJurisdiction: 'Wyoming, USA',
      localCourtVenue: venue,
    });
  });

  it('adds the six View Bonus terms of v3.3, naming platforms and "no limit" per language', () => {
    const v = buildAgreementValues('DT-2027-002', v33TermsOf('EN'));
    expect(Object.keys(v).sort()).toEqual(
      [...AGREEMENT_PLACEHOLDERS['v3.3']].sort()
    );
    expect(AGREEMENT_PLACEHOLDERS['v3.3']).toHaveLength(24);
    expect(v).toMatchObject({
      allowedPlatforms: 'Facebook Reels, TikTok, X',
      bonusGeoMode: 'VIEWS_AND_GEO',
      bonusGeoPlatforms: 'TikTok',
      viewBonusGraceDays: '9',
      maxBonusVideosPerContract: 'Unlimited',
      bonusMinPayoutUsd: '15.00',
    });
    expect(
      buildAgreementValues('X', v33TermsOf('TH')).maxBonusVideosPerContract
    ).toBe('ไม่จำกัด');
  });

  it.each([
    ['per-claim payout', { bonusPayoutTerms: 'PER_CLAIM_7BD' }],
    ['screenshot evidence', { bonusEvidenceMode: 'IMAGE_SCREENSHOT' }],
    ['no claim deadline', { viewBonusGraceDays: null }],
  ])('refuses v3.3 wording for %s', (_label, change) => {
    expect(() =>
      buildAgreementValues('X', { ...v33TermsOf('EN'), ...change })
    ).toThrow(/v3\.3 wording/);
  });

  it('has no template for the reserved v3.2 or an unknown version', () => {
    for (const agreementTemplateVersion of ['v3.2', 'v9']) {
      expect(() =>
        buildAgreementValues('X', {
          ...termsOf('EN'),
          agreementTemplateVersion,
        })
      ).toThrow();
    }
    expect(() => loadAgreementTemplate('v3.2', 'EN')).toThrow(/No agreement/);
  });

  it('refuses an empty contract number and figures Schedule A refuses', () => {
    expect(() => buildAgreementValues('  ', termsOf('EN'))).toThrow();
    expect(() =>
      buildAgreementValues('X', { ...termsOf('EN'), wholesalePriceUsd: '-1' })
    ).toThrow();
  });
});

describe('coalesceSplitTokens / fillXmlPart (synthetic runs)', () => {
  const values = buildAgreementValues('DT-1', termsOf('EN'));

  it('re-joins a token split over two and three runs, keeping the first run formatting', () => {
    const p =
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>No. {{contra</w:t></w:r>' +
      '<w:proofErr w:type="spellStart"/><w:r><w:t>ctNum</w:t></w:r>' +
      '<w:r><w:t>ber}} and {</w:t></w:r><w:r><w:t>{startDate}</w:t></w:r><w:r><w:t>}</w:t></w:r></w:p>';
    const joined = coalesceSplitTokens(p);
    expect(joined).toContain('{{contractNumber}}');
    expect(joined).toContain('{{startDate}}');
    // each token lands in the run it starts in; the first run keeps its formatting
    expect(joined).toContain(
      '<w:rPr><w:b/></w:rPr><w:t>No. {{contractNumber}}</w:t>'
    );
    expect(joined).toContain(
      '<w:t xml:space="preserve"> and {{startDate}}</w:t>'
    );
    const filled = fillXmlPart(p, values);
    expect(filled).toContain('<w:t>No. DT-1</w:t>');
    expect(filled).toContain('<w:t xml:space="preserve"> and 2027-01-01</w:t>');
    expect(filled).not.toMatch(/[{}]/);
    assertWellFormed(`<root xmlns:w="w">${filled}</root>`);
  });

  it('leaves a paragraph without a split token byte-identical', () => {
    const p = '<w:p><w:r><w:t>{{contractNumber}} stays</w:t></w:r></w:p>';
    expect(coalesceSplitTokens(p)).toBe(p);
  });

  it('refuses an unknown placeholder and a stray brace pair', () => {
    expect(() =>
      fillXmlPart('<w:p><w:r><w:t>{{nope}}</w:t></w:r></w:p>', values)
    ).toThrow(/Unknown placeholder/);
    expect(() =>
      assertNoPlaceholders([
        { name: 'word/document.xml', data: Buffer.from('<w:t>{{ 12 }}</w:t>') },
      ])
    ).toThrow(/unreplaced/);
    expect(() =>
      assertNoPlaceholders([
        { name: 'word/header1.xml', data: Buffer.from('<w:t>x }} y</w:t>') },
      ])
    ).toThrow(/unreplaced/);
  });

  it('fills a header and a footer part too', () => {
    const docx = writeZip([
      { name: '[Content_Types].xml', data: Buffer.from('<Types/>') },
      {
        name: 'word/document.xml',
        data: Buffer.from(
          '<w:document><w:p><w:r><w:t>{{contractNumber}}</w:t></w:r></w:p></w:document>'
        ),
      },
      {
        name: 'word/header1.xml',
        data: Buffer.from(
          '<w:hdr><w:p><w:r><w:t>H {{endDate}}</w:t></w:r></w:p></w:hdr>'
        ),
      },
      {
        name: 'word/footer1.xml',
        data: Buffer.from(
          '<w:ftr><w:p><w:r><w:t>{{scheduleASha256}}</w:t></w:r></w:p></w:ftr>'
        ),
      },
    ]);
    const out = readZip(fillAgreementDocx(docx, values));
    const text = (n: string): string =>
      (out.find((e) => e.name === n) as ZipEntry).data.toString('utf8');
    expect(text('word/document.xml')).toContain('DT-1');
    expect(text('word/header1.xml')).toContain('H 2027-12-31');
    expect(text('word/footer1.xml')).toContain(values.scheduleASha256);
  });
});

describe.each([
  ['v3.1', 'EN', termsOf],
  ['v3.1', 'TH', termsOf],
  ['v3.3', 'EN', v33TermsOf],
  ['v3.3', 'TH', v33TermsOf],
] as const)(
  'the bundled %s %s template',
  (version: TemplatedAgreementVersion, language, makeTerms) => {
    const placeholders = AGREEMENT_PLACEHOLDERS[version];
    const file = path.join(
      process.cwd(),
      'lib',
      'reseller',
      'templates',
      AGREEMENT_TEMPLATE_FILES[version][language]
    );

    /** The words of the body, without markup. */
    function plainText(
      templateVersion: TemplatedAgreementVersion,
      templateLanguage: 'EN' | 'TH'
    ): string {
      return readZip(loadAgreementTemplate(templateVersion, templateLanguage))
        .filter((e) => e.name === 'word/document.xml')
        .map(textOfEntry)
        .join('')
        .replace(/&apos;/g, "'");
    }

    it('is bundled and holds exactly the documented placeholders of its version', () => {
      expect(fs.existsSync(file)).toBe(true);
      expect(
        listPlaceholders(
          readZip(loadAgreementTemplate(version, language))
        ).sort()
      ).toEqual([...placeholders].sort());
    });

    it('gives the reseller the davintrade.app link that the system builds', () => {
      const text = readZip(loadAgreementTemplate(version, language))
        .filter((e) =>
          /^word\/(document|header\d*|footer\d*)\.xml$/.test(e.name)
        )
        .map(textOfEntry)
        .join('')
        // entities after the tags: Schedule A writes <partner_handle>
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      // Clause 6.1 and Schedule A
      expect(
        text.match(
          /davintrade\.app\/\?utm_source=[^&]+&utm_medium=reseller&utm_campaign=bio/g
        )
      ).toHaveLength(2);
      expect(text).not.toContain('davintrade.com/?');
      // Clause 1.1: the software is on davintrade.app only
      expect(text).not.toMatch(
        /(accessible via|ผ่านเว็บไซต์) davintrade\.app (and|และ) davintrade\.com/
      );
    });

    it('asks for no wholesale payment through Stripe (PAY-05)', () => {
      const text = readZip(loadAgreementTemplate(version, language))
        .filter((e) =>
          /^word\/(document|header\d*|footer\d*)\.xml$/.test(e.name)
        )
        .map(textOfEntry)
        .join('');
      expect(text).not.toContain('Stripe');
      // the two rails that stay: clause 3.4, clause 5.4 and Schedule A
      expect(text.match(/Skrill (or|หรือ) Wise/g)).toHaveLength(3);
    });

    it('takes USDT (TRC-20) for the wholesale price on the terms of clause 3.6 (STBL-01)', () => {
      const text = readZip(loadAgreementTemplate(version, language))
        .filter((e) => e.name === 'word/document.xml')
        .map(textOfEntry)
        .join('')
        .replace(/&apos;/g, "'");
      // clause 3.4 and Schedule A point at the clause
      expect(
        text.match(/USDT \(TRC-20\) (under Clause|ตามข้อ) 3\.6/g)
      ).toHaveLength(2);
      expect(text).toMatch(
        /3\.6 (Remittance in|การชำระเงินด้วย) USDT \(TRC-20\)/
      );
      // what the system does: 1:1 with the dollar, a TXID, the daily cut-off and batch
      const hour = (value: number): string =>
        `${String(value).padStart(2, '0')}:00`;
      for (const needle of [
        'USD 1.00',
        'TXID',
        hour(CUTOFF_HOUR_ICT),
        hour(ACTIVATION_HOUR_ICT),
      ]) {
        expect(text).toContain(needle);
      }
      // and nothing the system does not take
      expect(text).not.toMatch(/USDC|Polygon|Solana/);
    });

    it("records the reseller's specific consent to pay in USDT (clause 3.7)", () => {
      const text = plainText(version, language);
      // the owner's sentence, with the agreement's defined term for the reseller
      expect(text).toContain(
        language === 'TH'
          ? 'ตัวแทนจำหน่ายตกลงยินยอมชำระราคาส่งของการให้บริการ DavinTrade App แบบแผน PRO ด้วย USDT ซึ่งเป็นข้อตกลงระหว่างกิจการ DavinTrade App (ดาวินเทรดแอป) และตัวแทนจำหน่ายโดยเป็นการเฉพาะ'
          : 'Reseller agrees and consents to pay the Wholesale Price of the DavinTrade App PRO Plan service in USDT. This is a specific agreement between the DavinTrade App business (ดาวินเทรดแอป) and Reseller.'
      );
      // a choice stays a choice: it binds a payment made in USDT, Skrill and Wise remain
      expect(text).toMatch(
        /3\.7 [^.]*USDT[^.]*\.? ?(Where Reseller pays in USDT|ในกรณีที่ชำระด้วย USDT)/
      );
    });

    it('pays the View Bonus by Skrill, Wise or USDT (TRC-20) (clause 5.4; 5.3 in v3.1)', () => {
      const text = plainText(version, language);
      expect(text).toMatch(
        /(via Skrill or Wise, or in USDT \(TRC-20\) to the wallet registered|ผ่าน Skrill หรือ Wise หรือเป็น USDT \(TRC-20\) ไปยังกระเป๋าที่ลงทะเบียน)/
      );
      // the reseller can name it in the parties table
      expect(text).toContain('Skrill / Wise / USDT TRC-20');
    });

    it('asks for no United States tax form (clause 10.1)', () => {
      expect(plainText(version, language)).not.toContain('W-8');
    });

    // A sole proprietorship is not a company, and 2.3 says the reseller is not its agent.
    it('calls the sole proprietorship neither a company nor a principal', () => {
      const text = readZip(loadAgreementTemplate(version, language))
        .filter((e) =>
          /^word\/(document|header\d*|footer\d*)\.xml$/.test(e.name)
        )
        // a paragraph end is a word break, so mark it before the tags go
        .map((e) =>
          withoutTags(e.data.toString('utf8').replace(/<\/w:p>/g, ' '))
        )
        .join(' ');
      expect(
        text.match(/\bcompany(?![a-z])|principal|บริษัท|ตัวการ/gi)
      ).toBeNull();
      // the party the clauses name instead
      expect(text).toContain(
        language === 'TH' ? '"กิจการ" หรือ "DavinTrade"' : '("DavinTrade")'
      );
    });

    it('renders a valid .docx with every value and no {{ or }} left in any XML part', () => {
      const terms = makeTerms(language);
      const values: AgreementValues = buildAgreementValues(
        'DT-2027-001',
        terms
      );
      const source = loadAgreementTemplate(version, language);
      const buffer = fillAgreementDocx(source, values);

      // re-parse the output archive (every entry's CRC is verified on read)
      const entries = readZip(buffer);
      expect(entries.map(nameOf)).toEqual(readZip(source).map(nameOf));
      expect(entries.map(nameOf)).toEqual(
        expect.arrayContaining(['[Content_Types].xml', 'word/document.xml'])
      );

      for (const entry of entries.filter((e) => /\.(xml|rels)$/.test(e.name))) {
        const xml = entry.data.toString('utf8');
        expect(xml).not.toContain('{{');
        expect(xml).not.toContain('}}');
        assertWellFormed(xml);
      }
      for (const entry of entries.filter((e) =>
        /^word\/.*\.xml$/.test(e.name)
      )) {
        expect(entry.data.toString('utf8')).not.toMatch(/\{\{|\}\}/);
      }

      const xml = (
        entries.find((e) => e.name === 'word/document.xml') as ZipEntry
      ).data.toString('utf8');
      const visible = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
        .map((m) => m[1])
        .join('\n');
      for (const name of placeholders) {
        expect({
          name,
          found: visible.includes(escapeXml(values[name] as string)),
        }).toEqual({
          name,
          found: true,
        });
      }
      // the special characters of the venue are escaped, never raw
      expect(visible).toContain(
        'Courts of Bangkok &amp; &quot;Sons&quot; &lt;Ltd&gt; &apos;x&apos;'
      );
      expect(visible).toContain(values.scheduleASha256);
      expect(visible).toContain('MY, TH, VN');
      // binary parts are carried over untouched
      const before = readZip(source).find(
        (e) => e.name === 'docProps/thumbnail.jpeg'
      );
      const after = entries.find((e) => e.name === 'docProps/thumbnail.jpeg');
      expect(before && after && Buffer.compare(before.data, after.data)).toBe(
        0
      );
    });

    it('generateDraftAgreement names the file by contract number and language', () => {
      const draft = generateDraftAgreement({
        contractNumber: 'DT/2027 001',
        terms: makeTerms(language),
      });
      expect(draft.filename).toBe(
        `DavinTrade_Reseller_Agreement_DT_2027_001_${language}.docx`
      );
      expect(readZip(draft.buffer).length).toBeGreaterThan(5);
    });
  }
);
