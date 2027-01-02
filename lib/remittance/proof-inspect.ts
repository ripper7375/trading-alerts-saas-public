/**
 * What an uploaded payment proof goes through before anyone sees it (Remittance Agent M4b, design
 * rev 5.3, section 3.3 step 5 and section 9). Pure: bytes in, bytes out.
 *
 * - The type is read from the bytes, never from a header or a file name: JPEG, PNG, WebP or PDF.
 * - An image keeps its picture and loses its metadata. The software tag is read first, as a
 *   forensic signal.
 * - A PDF is not rewritten. It is refused if it can act: script, launch, open or additional
 *   actions, embedded files, rich media. Objects are read through pdf-lib (a byte search cannot see
 *   inside compressed objects), and the uncompressed text is searched too (pdf-lib keeps only the
 *   last copy of an object, and a reader may be pointed at an earlier one).
 *
 * @module lib/remittance/proof-inspect
 */

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib';

export type ProofMimeType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf';

export const PROOF_EXTENSIONS: Record<ProofMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export type ProofRejection =
  | 'UNSUPPORTED_TYPE'
  | 'UNREADABLE'
  | 'UNSAFE_PDF'
  | 'ENCRYPTED_PDF';

export class ProofRejectedError extends Error {
  constructor(readonly reason: ProofRejection) {
    super(`payment proof refused: ${reason}`);
    this.name = 'ProofRejectedError';
  }
}

export interface ProofMetadata {
  /** EXIF / PNG `Software`, or XMP `CreatorTool`. */
  softwareTag: string | null;
  producer: string | null;
  creator: string | null;
  /** One of the tags above names an image or PDF editor. */
  editorTag: boolean;
}

export interface InspectedProof {
  mimeType: ProofMimeType;
  /** What is stored: the picture without its metadata, or the PDF as it came. */
  bytes: Uint8Array;
  metadata: ProofMetadata;
}

const EDITORS =
  /photoshop|gimp|lightroom|snapseed|picsart|pixlr|photopea|canva|affinity|paint\.net|paintshop|coreldraw|ilovepdf|sejda|smallpdf|pdfescape/i;

/** Long enough to name a program; the values travel in a signed header. */
const TAG_LIMIT = 120;

const clean = (value: string | null | undefined): string | null => {
  const text = value
    ?.split('\u0000')[0]
    ?.replace(/[^\x20-\x7e]/g, '')
    .trim();
  return text ? text.slice(0, TAG_LIMIT) : null;
};

const latin1 = (bytes: Uint8Array, start: number, end: number): string =>
  Buffer.from(bytes.subarray(start, end)).toString('latin1');

const unreadable = (): ProofRejectedError =>
  new ProofRejectedError('UNREADABLE');

const PNG_SIGNATURE = '\x89PNG\r\n\x1a\n';

export function sniffMimeType(bytes: Uint8Array): ProofMimeType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (latin1(bytes, 0, 8) === PNG_SIGNATURE) return 'image/png';
  if (latin1(bytes, 0, 4) === 'RIFF' && latin1(bytes, 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (latin1(bytes, 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

/** The `Software` entry of a TIFF block (the body of EXIF), or null. */
function tiffSoftware(tiff: Uint8Array): string | null {
  const view = Buffer.from(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const order = view.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return null;
  const little = order === 'II';
  const u16 = (at: number) =>
    little ? view.readUInt16LE(at) : view.readUInt16BE(at);
  const u32 = (at: number) =>
    little ? view.readUInt32LE(at) : view.readUInt32BE(at);
  try {
    const directory = u32(4);
    const entries = u16(directory);
    for (let index = 0; index < entries; index += 1) {
      const entry = directory + 2 + index * 12;
      if (u16(entry) !== 0x0131 || u16(entry + 2) !== 2) continue;
      const length = u32(entry + 4);
      const at = length <= 4 ? entry + 8 : u32(entry + 8);
      return view.toString('latin1', at, at + Math.min(length, 200));
    }
  } catch {
    return null;
  }
  return null;
}

const XMP_CREATOR_TOOL = /CreatorTool(?:="([^"]{1,200})"|>([^<]{1,200})<)/;

function xmpSoftware(text: string): string | null {
  const match = XMP_CREATOR_TOOL.exec(text);
  return match?.[1] ?? match?.[2] ?? null;
}

interface Stripped {
  bytes: Uint8Array;
  software: string | null;
}

// ─── JPEG ────────────────────────────────────────────────────────────────────

/** APP1 to APP15 and comments go. APP0 (JFIF) and Adobe's colour-space marker stay. */
function stripJpeg(bytes: Uint8Array): Stripped {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Uint8Array[] = [bytes.subarray(0, 2)];
  let software: string | null = null;
  let at = 2;

  for (;;) {
    if (bytes[at] !== 0xff) throw unreadable();
    while (bytes[at + 1] === 0xff) at += 1;
    const marker = bytes[at + 1];
    if (marker === undefined) throw unreadable();
    if (marker === 0xd9) {
      out.push(bytes.subarray(at, at + 2));
      break; // Whatever follows the end of the image is dropped.
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(bytes.subarray(at, at + 2));
      at += 2;
      continue;
    }

    // Reading past the end throws, which reads as an unreadable file.
    const length = view.readUInt16BE(at + 2);
    const end = at + 2 + length;
    if (length < 2 || end > bytes.length) throw unreadable();

    const isApp = marker >= 0xe1 && marker <= 0xef;
    const isAdobe =
      marker === 0xee && latin1(bytes, at + 4, at + 9) === 'Adobe';
    if ((isApp && !isAdobe) || marker === 0xfe) {
      if (marker === 0xe1) {
        const payload = bytes.subarray(at + 4, end);
        software ??=
          latin1(payload, 0, 6) === 'Exif\0\0'
            ? tiffSoftware(payload.subarray(6))
            : xmpSoftware(latin1(payload, 0, payload.length));
      }
    } else {
      out.push(bytes.subarray(at, end));
    }
    at = end;

    // After a scan header comes entropy-coded data, up to the next real marker.
    if (marker === 0xda) {
      const start = at;
      while (at + 1 < bytes.length) {
        const next = bytes[at + 1]!;
        if (
          bytes[at] === 0xff &&
          next !== 0x00 &&
          next !== 0xff &&
          !(next >= 0xd0 && next <= 0xd7)
        ) {
          break;
        }
        at += 1;
      }
      if (at + 1 >= bytes.length) throw unreadable();
      out.push(bytes.subarray(start, at));
    }
  }
  return { bytes: Buffer.concat(out), software };
}

// ─── PNG ─────────────────────────────────────────────────────────────────────

/** Ancillary chunks that change how the picture is drawn. Every other ancillary chunk goes. */
const PNG_DRAWING_CHUNKS = new Set([
  'tRNS',
  'cHRM',
  'gAMA',
  'iCCP',
  'sBIT',
  'sRGB',
  'bKGD',
  'hIST',
  'pHYs',
  'sPLT',
  'acTL',
  'fcTL',
  'fdAT',
]);

function stripPng(bytes: Uint8Array): Stripped {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Uint8Array[] = [bytes.subarray(0, 8)];
  let software: string | null = null;
  let at = 8;

  for (;;) {
    if (at + 12 > bytes.length) throw unreadable();
    const length = view.readUInt32BE(at);
    const type = latin1(bytes, at + 4, at + 8);
    const end = at + 12 + length;
    if (end > bytes.length) throw unreadable();
    if (at === 8 && type !== 'IHDR') throw unreadable();

    // An upper-case first letter marks a chunk the picture cannot be drawn without.
    if (/^[A-Z]/.test(type) || PNG_DRAWING_CHUNKS.has(type)) {
      out.push(bytes.subarray(at, end));
    } else if (type === 'tEXt') {
      const text = latin1(bytes, at + 8, end - 4);
      if (text.startsWith('Software\0')) software ??= text.slice(9);
    } else if (type === 'eXIf') {
      software ??= tiffSoftware(bytes.subarray(at + 8, end - 4));
    } else if (type === 'iTXt') {
      software ??= xmpSoftware(latin1(bytes, at + 8, end - 4));
    }
    at = end;
    if (type === 'IEND') break; // Whatever follows is dropped.
  }
  return { bytes: Buffer.concat(out), software };
}

// ─── WebP ────────────────────────────────────────────────────────────────────

const WEBP_CHUNKS = new Set([
  'VP8 ',
  'VP8L',
  'VP8X',
  'ALPH',
  'ANIM',
  'ANMF',
  'ICCP',
]);
/** The EXIF and XMP bits of the VP8X flags byte. */
const VP8X_METADATA_FLAGS = 0x0c;

function stripWebp(bytes: Uint8Array): Stripped {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = 8 + view.readUInt32LE(4);
  if (end > bytes.length) throw unreadable();
  const out: Uint8Array[] = [];
  let software: string | null = null;
  let hasPicture = false;
  let at = 12;

  while (at + 8 <= end) {
    const type = latin1(bytes, at, at + 4);
    const size = view.readUInt32LE(at + 4);
    const next = at + 8 + size + (size % 2);
    if (at + 8 + size > end) throw unreadable();
    const data = bytes.subarray(at + 8, at + 8 + size);

    if (WEBP_CHUNKS.has(type)) {
      const chunk = Buffer.alloc(next - at);
      chunk.set(bytes.subarray(at, Math.min(next, bytes.length)));
      if (type === 'VP8X') chunk[8] = chunk[8]! & ~VP8X_METADATA_FLAGS;
      else if (type !== 'ALPH' && type !== 'ANIM' && type !== 'ICCP') {
        hasPicture = true;
      }
      out.push(chunk);
    } else if (type === 'EXIF') {
      software ??= tiffSoftware(
        latin1(data, 0, 6) === 'Exif\0\0' ? data.subarray(6) : data
      );
    } else if (type === 'XMP ') {
      software ??= xmpSoftware(latin1(data, 0, data.length));
    }
    at = next;
  }
  if (!hasPicture) throw unreadable();

  const body = Buffer.concat(out);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return { bytes: Buffer.concat([head, body]), software };
}

// ─── PDF ─────────────────────────────────────────────────────────────────────

const FORBIDDEN_PDF_NAMES = new Set([
  'JavaScript',
  'JS',
  'Launch',
  'OpenAction',
  'AA',
  'EmbeddedFiles',
  'RichMedia',
]);

/** A PDF name as a reader sees it: `/J#61vaScript` is `JavaScript`, in either letter case. */
const decodeName = (name: string): string =>
  name
    .replace(/^\//, '')
    .replace(/#([0-9a-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16))
    );

const isForbidden = (name: PDFName): boolean =>
  FORBIDDEN_PDF_NAMES.has(decodeName(name.decodeText()));

/** The text of the file outside its streams: objects written plainly, every copy of them. */
function plainObjectText(bytes: Uint8Array): string {
  return latin1(bytes, 0, bytes.length).replace(
    /\bstream\r?\n[\s\S]*?endstream/g,
    'stream endstream'
  );
}

/** A name in that text, up to the next delimiter. */
const NAME_IN_TEXT = /\/([^\x00\t\n\f\r ()<>[\]{}/%]+)/g;

function textHasForbiddenName(text: string): boolean {
  for (const match of text.matchAll(NAME_IN_TEXT)) {
    if (FORBIDDEN_PDF_NAMES.has(decodeName(match[1]!))) return true;
  }
  return false;
}

/** Walks one object; references are skipped, every indirect object is visited by the caller. */
function holdsForbiddenName(value: unknown, depth = 0): boolean {
  if (depth > 100) throw unreadable();
  if (value instanceof PDFName) return isForbidden(value);
  if (value instanceof PDFStream) {
    return holdsForbiddenName(value.dict, depth + 1);
  }
  if (value instanceof PDFDict) {
    return value
      .entries()
      .some(
        ([key, entry]) =>
          isForbidden(key) || holdsForbiddenName(entry, depth + 1)
      );
  }
  if (value instanceof PDFArray) {
    return value
      .asArray()
      .some((entry) => holdsForbiddenName(entry, depth + 1));
  }
  return false;
}

async function inspectPdf(
  bytes: Uint8Array
): Promise<{ producer: string | null; creator: string | null }> {
  const text = plainObjectText(bytes);
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, {
      updateMetadata: false,
      // An object the parser cannot read is one it cannot check.
      throwOnInvalidObject: true,
    });
  } catch {
    throw /\/Encrypt\b/.test(text)
      ? new ProofRejectedError('ENCRYPTED_PDF')
      : unreadable();
  }

  const objects = document.context.enumerateIndirectObjects();
  if (objects.length === 0) throw unreadable();
  if (
    textHasForbiddenName(text) ||
    objects.some(([, object]) => holdsForbiddenName(object))
  ) {
    throw new ProofRejectedError('UNSAFE_PDF');
  }

  const read = (get: () => string | undefined): string | null => {
    try {
      return clean(get());
    } catch {
      return null;
    }
  };
  return {
    producer: read(() => document.getProducer()),
    creator: read(() => document.getCreator()),
  };
}

// ─── The inspection ──────────────────────────────────────────────────────────

const STRIPPERS = {
  'image/jpeg': stripJpeg,
  'image/png': stripPng,
  'image/webp': stripWebp,
} as const;

/** @throws ProofRejectedError */
export async function inspectProof(bytes: Uint8Array): Promise<InspectedProof> {
  const mimeType = sniffMimeType(bytes);
  if (!mimeType) throw new ProofRejectedError('UNSUPPORTED_TYPE');

  let stored: Uint8Array = bytes;
  let software: string | null = null;
  let producer: string | null = null;
  let creator: string | null = null;
  try {
    if (mimeType === 'application/pdf') {
      ({ producer, creator } = await inspectPdf(bytes));
    } else {
      const stripped = STRIPPERS[mimeType](bytes);
      stored = stripped.bytes;
      software = clean(stripped.software);
    }
  } catch (error) {
    if (error instanceof ProofRejectedError) throw error;
    // A short or inconsistent file: a read past its end, a value out of range.
    throw unreadable();
  }

  return {
    mimeType,
    bytes: stored,
    metadata: {
      softwareTag: software,
      producer,
      creator,
      editorTag: [software, producer, creator].some(
        (tag) => tag !== null && EDITORS.test(tag)
      ),
    },
  };
}
