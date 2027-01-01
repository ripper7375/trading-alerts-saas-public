/**
 * Rule UB-UPL-001 (design v1.2 §8.3, order UB-6b). Pure: this only reads; what an upload accepts
 * is decided elsewhere.
 *
 * @module lib/security/user-ban/upload-check
 */

export interface UploadFinding {
  matchClass:
    | 'upload.traversal-name'
    | 'upload.script'
    | 'upload.markup'
    | 'upload.executable';
  /** `file.name` for the name, `file` for the content. */
  field: 'file' | 'file.name';
  /** Not yet cleaned for display. */
  extract: string;
  /** What the digest is taken of. */
  value: string | Uint8Array;
}

const TRAVERSAL_NAME = /(?:^|[/\\])\.\.(?:[/\\]|$)|\.\.%2f|%2e%2e|\u0000/i;
/** A name or declared type that says the file is a picture or a document. */
const PICTURE_NAME = /\.(?:jpe?g|png|gif|webp|bmp|heic|heif|svg|pdf)$/i;
const PICTURE_TYPE = /^(?:image\/|application\/pdf)/i;
const EXTRACT_BYTES = 400;

/** Starts of text files. */
const TEXT_STARTS: ReadonlyArray<
  readonly [UploadFinding['matchClass'], RegExp]
> = [
  ['upload.script', /^(?:<\?php|<script[\s/>]|#![ \t]?\/)/i],
  ['upload.markup', /^(?:<!doctype html|<html[\s>]|<svg[\s>]|<\?xml)/],
];
/** Script carried by a markup file. */
const ACTIVE_CONTENT = /<script[\s/>]|[\s/"']on[a-z]{3,20}\s?=/i;
/** Looked for inside a picture. */
const EMBEDDED = ['<?php', '<script'];

const at = (bytes: Uint8Array, offset: number, magic: number[]): boolean =>
  magic.every((byte, i) => bytes[offset + i] === byte);

function isPicture(bytes: Uint8Array): boolean {
  return (
    at(bytes, 0, [0xff, 0xd8, 0xff]) ||
    at(bytes, 0, [0x89, 0x50, 0x4e, 0x47]) ||
    at(bytes, 0, [0x25, 0x50, 0x44, 0x46]) ||
    at(bytes, 0, [0x47, 0x49, 0x46, 0x38]) ||
    (at(bytes, 0, [0x52, 0x49, 0x46, 0x46]) &&
      at(bytes, 8, [0x57, 0x45, 0x42, 0x50]))
  );
}

function isProgram(bytes: Uint8Array): boolean {
  // ELF and Mach-O, either byte order; Java class files and universal binaries.
  if (
    at(bytes, 0, [0x7f, 0x45, 0x4c, 0x46]) ||
    at(bytes, 0, [0xfe, 0xed, 0xfa, 0xce]) ||
    at(bytes, 0, [0xfe, 0xed, 0xfa, 0xcf]) ||
    at(bytes, 0, [0xce, 0xfa, 0xed, 0xfe]) ||
    at(bytes, 0, [0xcf, 0xfa, 0xed, 0xfe]) ||
    at(bytes, 0, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return true;
  }
  // A Windows program: `MZ`, and `PE\0\0` where the header says.
  if (!at(bytes, 0, [0x4d, 0x5a]) || bytes.length < 64) return false;
  const header = bytes[0x3c]! | (bytes[0x3d]! << 8) | (bytes[0x3e]! * 0x10000);
  return at(bytes, header, [0x50, 0x45, 0, 0]);
}

const textOf = (bytes: Uint8Array, from: number): string =>
  Buffer.from(bytes.subarray(from, from + EXTRACT_BYTES)).toString('utf8');

export function checkUploadContent(input: {
  bytes: Uint8Array;
  name: string;
  type?: string;
}): UploadFinding | null {
  const { bytes, name, type = '' } = input;
  if (TRAVERSAL_NAME.test(name)) {
    return {
      matchClass: 'upload.traversal-name',
      field: 'file.name',
      extract: name,
      value: name,
    };
  }
  if (!PICTURE_NAME.test(name) && !PICTURE_TYPE.test(type)) return null;

  const found = (
    matchClass: UploadFinding['matchClass'],
    extract: string
  ): UploadFinding => ({
    matchClass,
    field: 'file',
    extract,
    value: bytes,
  });

  // One byte to one character, so that an index is a position in the file.
  const content = Buffer.from(bytes).toString('latin1').toLowerCase();
  if (isPicture(bytes)) {
    for (const marker of EMBEDDED) {
      const index = content.indexOf(marker);
      if (index >= 0) return found('upload.script', textOf(bytes, index));
    }
    return null;
  }
  if (isProgram(bytes)) return found('upload.executable', name);

  // Past a byte order mark and leading white space.
  const from = /^(?:\u00ef\u00bb\u00bf)?\s{0,1000}/.exec(content)![0].length;
  const start = content.slice(from, from + 100);
  const kind = TEXT_STARTS.find(([, pattern]) => pattern.test(start));
  if (!kind) return null;

  // SVG is handled apart.
  const drawing = /\.svg$/i.test(name) || /^image\/svg/i.test(type);
  const active = kind[0] === 'upload.markup' && ACTIVE_CONTENT.test(content);
  if (drawing && kind[0] === 'upload.markup') {
    return active ? found('upload.script', textOf(bytes, from)) : null;
  }
  return found(kind[0], textOf(bytes, from));
}
