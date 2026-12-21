/**
 * @jest-environment node
 *
 * UB-1b / Deviation D2: `operation-service/packages/types` is a TRACKED COPY of `packages/types`
 * (the service Dockerfile builds from its own copy, and nothing else keeps the two equal). This
 * test pins the user-ban subpaths of both copies together: same file list, same content (line
 * endings ignored), the same `exports` and `typesVersions` entries, and no accidental use of the
 * subpaths from the root barrel.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..');
const MONOLITH = join(ROOT, 'packages', 'types');
const SERVICE = join(ROOT, 'operation-service', 'packages', 'types');

const SUBPATHS = ['user-ban', 'user-ban-server'] as const;

function listFiles(folder: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        out.push(relative(folder, full).replace(/\\/g, '/'));
      }
    }
  };
  if (existsSync(folder)) {
    walk(folder);
  }
  return out.sort();
}

function normalised(file: string): string {
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

describe.each(SUBPATHS)('user-ban shared code parity: %s', (subpath) => {
  const monolithDir = join(MONOLITH, 'src', subpath);
  const serviceDir = join(SERVICE, 'src', subpath);

  it('exists in both copies and is not empty', () => {
    expect(listFiles(monolithDir).length).toBeGreaterThan(0);
    expect(listFiles(serviceDir).length).toBeGreaterThan(0);
  });

  it('has the same file list in both copies', () => {
    expect(listFiles(serviceDir)).toEqual(listFiles(monolithDir));
  });

  it('has equal content in both copies, ignoring line endings', () => {
    for (const file of listFiles(monolithDir)) {
      expect({ file, text: normalised(join(serviceDir, file)) }).toEqual({
        file,
        text: normalised(join(monolithDir, file)),
      });
    }
  });

  it('has the same exports and typesVersions entry in both package.json files', () => {
    const read = (dir: string) =>
      JSON.parse(normalised(join(dir, 'package.json'))) as {
        exports: Record<string, unknown>;
        typesVersions: { '*': Record<string, unknown> };
      };
    const monolith = read(MONOLITH);
    const service = read(SERVICE);
    expect(monolith.exports[`./${subpath}`]).toEqual({
      types: `./dist/${subpath}/index.d.ts`,
      default: `./dist/${subpath}/index.js`,
    });
    expect(service.exports[`./${subpath}`]).toEqual(
      monolith.exports[`./${subpath}`]
    );
    expect(monolith.typesVersions['*'][subpath]).toEqual([
      `dist/${subpath}/index.d.ts`,
    ]);
    expect(service.typesVersions['*'][subpath]).toEqual(
      monolith.typesVersions['*'][subpath]
    );
  });
});

describe('user-ban shared code placement', () => {
  it('keeps both subpaths out of the root barrel of both copies', () => {
    for (const dir of [MONOLITH, SERVICE]) {
      const barrel = normalised(join(dir, 'src', 'index.ts'));
      expect(barrel).not.toMatch(/user-ban/);
    }
  });

  it('keeps Node-only imports out of the isomorphic subpath', () => {
    const folder = join(MONOLITH, 'src', 'user-ban');
    for (const file of listFiles(folder)) {
      const source = normalised(join(folder, file));
      expect(source).not.toMatch(/from ['"]node:/);
      expect(source).not.toMatch(/require\(['"](node:|crypto|net|fs)/);
      expect(source).not.toMatch(/from ['"](crypto|net|fs|buffer)['"]/);
    }
  });

  it('keeps the two package.json files equal apart from engines.node (Deviation D2)', () => {
    const read = (dir: string) => {
      const doc = JSON.parse(normalised(join(dir, 'package.json'))) as {
        engines?: unknown;
      };
      delete doc.engines;
      return doc;
    };
    expect(read(SERVICE)).toEqual(read(MONOLITH));
  });
});
