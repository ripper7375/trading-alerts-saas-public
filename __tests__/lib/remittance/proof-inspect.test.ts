/**
 * @jest-environment node
 */
/**
 * What an uploaded payment proof goes through before anyone sees it (Remittance Agent M4b):
 * the type is read from the bytes, image metadata is removed, and a PDF that can act is refused.
 */
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  StandardFonts,
} from 'pdf-lib';

import {
  inspectProof,
  ProofRejectedError,
  sniffMimeType,
} from '@/lib/remittance/proof-inspect';

const ascii = (text: string): Buffer => Buffer.from(text, 'latin1');

// ─── Fixtures ────────────────────────────────────────────────────────────────

const segment = (marker: number, payload: Buffer): Buffer => {
  const head = Buffer.alloc(4);
  head[0] = 0xff;
  head[1] = marker;
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
};

/** A little-endian TIFF block with one IFD0 entry: Software. */
function tiffWithSoftware(software: string): Buffer {
  const value = ascii(`${software}\0`);
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0131, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(value.length, 14);
  tiff.writeUInt32LE(tiff.length, 18);
  return Buffer.concat([tiff, value]);
}

const SCAN = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);

function jpeg(options: { software?: string; trailing?: string } = {}): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, ascii('JFIF\0\x01\x02\0\0\x01\0\x01\0\0')),
    segment(
      0xe1,
      Buffer.concat([
        ascii('Exif\0\0'),
        tiffWithSoftware(options.software ?? '17.5.1'),
      ])
    ),
    segment(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x>GPSSECRET</x>')),
    segment(0xe2, ascii('ICC_PROFILE\0PROFILESECRET')),
    segment(0xee, ascii('Adobe\0d\0\0\0\0\0')),
    segment(0xfe, ascii('COMMENTSECRET')),
    segment(0xdb, Buffer.alloc(65)),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    SCAN,
    Buffer.from([0xff, 0xd9]),
    ascii(options.trailing ?? ''),
  ]);
}

const pngChunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, data, Buffer.alloc(4)]);
};

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function png(options: { software?: string } = {}): Buffer {
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', Buffer.alloc(13)),
    pngChunk('pHYs', Buffer.alloc(9)),
    pngChunk(
      'tEXt',
      ascii(`Software\0${options.software ?? 'Screenshot tool'}`)
    ),
    pngChunk('iTXt', ascii('XML:com.adobe.xmp\0GPSSECRET')),
    pngChunk('zTXt', ascii('Comment\0\0ZSECRET')),
    pngChunk('eXIf', tiffWithSoftware('EXIFSECRET')),
    pngChunk('prVt', ascii('PRIVATESECRET')),
    pngChunk('IDAT', ascii('pixels')),
    pngChunk('IEND', Buffer.alloc(0)),
    ascii('TRAILINGSECRET'),
  ]);
}

const riffChunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
};

function webp(): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x2c; // ICC, EXIF and XMP flags
  const body = Buffer.concat([
    ascii('WEBP'),
    riffChunk('VP8X', vp8x),
    riffChunk('VP8 ', ascii('pixels!')),
    riffChunk('EXIF', tiffWithSoftware('GIMP 2.10')),
    riffChunk('XMP ', ascii('<x>GPSSECRET</x>')),
  ]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body, ascii('TRAILINGSECRET')]);
}

async function pdf(
  mutate?: (doc: PDFDocument) => void,
  useObjectStreams = false
): Promise<Buffer> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([200, 200]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Transfer receipt', { x: 10, y: 180, size: 10, font });
  doc.setProducer('Bank Core 4.2');
  doc.setCreator('Net Banking');
  mutate?.(doc);
  return Buffer.from(await doc.save({ useObjectStreams }));
}

const rejection = async (bytes: Buffer): Promise<string> => {
  try {
    await inspectProof(bytes);
  } catch (error) {
    if (error instanceof ProofRejectedError) return error.reason;
    throw error;
  }
  return 'ACCEPTED';
};

// ─── Types ───────────────────────────────────────────────────────────────────

describe('the type is read from the bytes', () => {
  it('knows the four that are allowed', async () => {
    expect(sniffMimeType(jpeg())).toBe('image/jpeg');
    expect(sniffMimeType(png())).toBe('image/png');
    expect(sniffMimeType(webp())).toBe('image/webp');
    expect(sniffMimeType(await pdf())).toBe('application/pdf');
  });

  it.each([
    ['SVG', '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'],
    ['XML SVG', '<?xml version="1.0"?><svg/>'],
    ['HTML', '<!doctype html><script>alert(1)</script>'],
    ['GIF', 'GIF89a\x01\0\x01\0\0\0\0;'],
    ['a RIFF that is not WebP', 'RIFF\x04\0\0\0WAVE'],
    ['nothing', ''],
  ])('refuses %s', async (_name, text) => {
    expect(sniffMimeType(ascii(text))).toBeNull();
    expect(await rejection(ascii(text))).toBe('UNSUPPORTED_TYPE');
  });
});

// ─── Images ──────────────────────────────────────────────────────────────────

describe('image metadata is captured, then removed', () => {
  it('JPEG: APP1 to APP15 and comments go, the picture stays', async () => {
    const result = await inspectProof(jpeg({ trailing: 'TRAILINGSECRET' }));
    const out = Buffer.from(result.bytes);
    expect(out.includes(ascii('SECRET'))).toBe(false);
    expect(out.includes(ascii('Exif'))).toBe(false);
    expect(out.includes(SCAN)).toBe(true);
    expect(out.includes(ascii('JFIF'))).toBe(true);
    // APP14 tells a decoder the colour space; without it colours can come out wrong.
    expect(out.includes(ascii('Adobe'))).toBe(true);
    expect(out.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(result.mimeType).toBe('image/jpeg');
    expect(result.metadata.softwareTag).toBe('17.5.1');
    expect(result.metadata.editorTag).toBe(false);
  });

  it('JPEG: an image editor is flagged', async () => {
    const result = await inspectProof(
      jpeg({ software: 'Adobe Photoshop 25.0' })
    );
    expect(result.metadata.editorTag).toBe(true);
  });

  it('JPEG: a cut-off file is refused', async () => {
    expect(await rejection(jpeg().subarray(0, 40))).toBe('UNREADABLE');
  });

  it('PNG: text and private chunks go, drawing chunks stay', async () => {
    const result = await inspectProof(png());
    const out = Buffer.from(result.bytes);
    expect(out.includes(ascii('SECRET'))).toBe(false);
    for (const type of ['IHDR', 'pHYs', 'IDAT', 'IEND']) {
      expect(out.includes(ascii(type))).toBe(true);
    }
    for (const type of ['tEXt', 'iTXt', 'zTXt', 'eXIf']) {
      expect(out.includes(ascii(type))).toBe(false);
    }
    expect(result.metadata.softwareTag).toBe('Screenshot tool');
  });

  it('PNG: a chunk longer than the file is refused', async () => {
    expect(await rejection(png().subarray(0, 30))).toBe('UNREADABLE');
  });

  it('WebP: EXIF and XMP go, their flags are cleared and the size is rewritten', async () => {
    const result = await inspectProof(webp());
    const out = Buffer.from(result.bytes);
    expect(out.includes(ascii('SECRET'))).toBe(false);
    expect(out.includes(ascii('EXIF'))).toBe(false);
    expect(out.includes(ascii('XMP '))).toBe(false);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    const flags = out[out.indexOf(ascii('VP8X')) + 8]!;
    expect(flags & 0x0c).toBe(0);
    expect(flags & 0x20).toBe(0x20);
    expect(result.metadata.softwareTag).toBe('GIMP 2.10');
    expect(result.metadata.editorTag).toBe(true);
  });
});

// ─── PDF ─────────────────────────────────────────────────────────────────────

describe('a PDF that can act is refused', () => {
  it('accepts a plain receipt unchanged and keeps its producer', async () => {
    const bytes = await pdf();
    const result = await inspectProof(bytes);
    expect(Buffer.from(result.bytes)).toEqual(bytes);
    expect(result.metadata).toMatchObject({
      producer: 'Bank Core 4.2',
      creator: 'Net Banking',
      editorTag: false,
    });
  });

  it.each([false, true])(
    'refuses /JavaScript (compressed objects: %s)',
    async (useObjectStreams) => {
      const bytes = await pdf((doc) => {
        doc.catalog.set(
          PDFName.of('OpenAction'),
          doc.context.obj({
            S: 'JavaScript',
            JS: PDFString.of('app.alert(1)'),
          })
        );
      }, useObjectStreams);
      expect(await rejection(bytes)).toBe('UNSAFE_PDF');
    }
  );

  it.each([
    'JavaScript',
    'JS',
    'Launch',
    'OpenAction',
    'AA',
    'EmbeddedFiles',
    'RichMedia',
  ])('refuses /%s hidden in a compressed object', async (name) => {
    const bytes = await pdf((doc) => {
      const hidden = doc.context.register(
        doc.context.obj({ [name]: PDFHexString.of('00') })
      );
      doc.catalog.set(PDFName.of('Extra'), hidden);
    }, true);
    expect(bytes.includes(ascii(`/${name}`))).toBe(false);
    expect(await rejection(bytes)).toBe('UNSAFE_PDF');
  });

  it.each(['J#61vaScript', 'J#61#76aScript', '#4a#53', '#4A#53'])(
    'reads the escaped name /%s',
    async (name) => {
      const bytes = Buffer.from(
        `%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R /A << /S /${name} >> >>\nendobj\n` +
          '2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n' +
          'trailer\n<< /Root 1 0 R >>\n%%EOF\n',
        'latin1'
      );
      expect(await rejection(bytes)).toBe('UNSAFE_PDF');
    }
  );

  it('refuses an action object that a later copy hides', async () => {
    const bytes = Buffer.from(
      '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /OpenAction 3 0 R >>\nendobj\n' +
        '1 0 obj\n<< /Type /Catalog >>\nendobj\n' +
        'trailer\n<< /Root 1 0 R >>\n%%EOF\n',
      'latin1'
    );
    expect(await rejection(bytes)).toBe('UNSAFE_PDF');
  });

  it('refuses a password-protected file', async () => {
    const bytes = Buffer.from(
      '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n' +
        '2 0 obj\n<< /Filter /Standard >>\nendobj\n' +
        'trailer\n<< /Root 1 0 R /Encrypt 2 0 R >>\n%%EOF\n',
      'latin1'
    );
    expect(await rejection(bytes)).toBe('ENCRYPTED_PDF');
  });

  it('refuses a file that only starts like a PDF', async () => {
    expect(await rejection(ascii('%PDF-1.7\nnot a document'))).toBe(
      'UNREADABLE'
    );
  });
});
