// node --test scripts/ci/bundle-budget.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { check, measure } from './bundle-budget.mjs';

const MB = 1024 * 1024;
const made = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const thai = Object.fromEntries(
  Array.from({ length: 40 }, (_, i) => [
    `key.${i}`,
    `ข้อความทดสอบสำหรับตรวจพจนานุกรม ลำดับที่ ${i}`,
  ])
);

/**
 * A minimal build: one page and one API route. `files` adds or replaces files;
 * `pageTrace` and `routeTrace` list extra traced files from the project root.
 */
function build({ files = {}, pageTrace = [], routeTrace = [] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-'));
  made.push(root);
  const trace = (entry, extra) =>
    JSON.stringify({
      files: ['lib/shared.js', ...extra].map((file) =>
        path.relative(path.dirname(entry), file).split(path.sep).join('/')
      ),
    });
  const page = '.next/server/app/a/page.js';
  const route = '.next/server/app/api/b/route.js';
  const all = {
    'lib/i18n/dictionaries/th.json': JSON.stringify(thai),
    'lib/shared.js': 'x'.repeat(MB),
    [page]: 'p'.repeat(MB),
    [route]: 'r'.repeat(MB / 2),
    [`${page}.nft.json`]: trace(page, pageTrace),
    [`${route}.nft.json`]: trace(route, routeTrace),
    '.next/static/chunks/a.js': 'console.log(1);',
    ...files,
  };
  for (const [file, content] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return root;
}

const roomy = {
  pagesFunctionMB: 10,
  routeHandlersFunctionMB: 10,
  browserJsGzipMB: 1,
  nextFolderMB: 10,
};
const violationsOf = (root, budget = roomy) =>
  check(measure(root), budget).violations.join('\n');

describe('measure', () => {
  it('adds up what the pages and the API routes carry, each file once', () => {
    const measured = measure(build());

    assert.equal(Math.round(measured.pagesFunctionMB * 10) / 10, 2);
    assert.equal(Math.round(measured.routeHandlersFunctionMB * 10) / 10, 1.5);
    assert.ok(measured.browserJsGzipMB > 0);
  });

  it('leaves the build cache and source maps out of the .next size', () => {
    const measured = measure(
      build({
        files: {
          '.next/cache/turbopack/blob': 'c'.repeat(5 * MB),
          '.next/server/app/a/page.js.map': 'm'.repeat(5 * MB),
        },
      })
    );

    assert.ok(measured.nextFolderMB < 2, String(measured.nextFolderMB));
  });

  it('stops when there is no build', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-'));
    made.push(empty);

    assert.throws(() => measure(empty), /next build/);
  });
});

describe('check', () => {
  it('passes a build inside its budget', () => {
    assert.equal(violationsOf(build()), '');
  });

  it('names the measure that grew past its limit', () => {
    const found = violationsOf(build(), { ...roomy, pagesFunctionMB: 1.5 });

    assert.match(found, /pagesFunctionMB/);
    assert.doesNotMatch(found, /routeHandlersFunctionMB/);
  });

  it('refuses a measure with no limit', () => {
    const { nextFolderMB, ...partial } = roomy;

    assert.match(violationsOf(build(), partial), /nextFolderMB/);
  });

  it('refuses a dictionary in the trace of an API route', () => {
    const root = build({ routeTrace: ['lib/i18n/dictionaries/th.json'] });

    assert.match(violationsOf(root), /API route.*dictionar/i);
  });

  it('lets a page trace a dictionary', () => {
    const root = build({ pageTrace: ['lib/i18n/dictionaries/th.json'] });

    assert.equal(violationsOf(root), '');
  });

  it('refuses a dictionary bundled into a server chunk', () => {
    const root = build({
      files: {
        '.next/server/chunks/ssr/abc.js': `module.exports=JSON.parse('${JSON.stringify(thai)}')`,
      },
    });

    assert.match(violationsOf(root), /bundled.*abc\.js/i);
  });

  it('refuses fixtures and documents in a trace', () => {
    const root = build({
      pageTrace: ['davintrade-stack-d-and-e/golden/bundle.json'],
      files: { 'davintrade-stack-d-and-e/golden/bundle.json': '{}' },
    });

    assert.match(violationsOf(root), /davintrade-stack-d-and-e/);
  });

  it('fails when it finds no page or no API route to measure', () => {
    const root = build();
    fs.rmSync(path.join(root, '.next/server/app/api'), { recursive: true });

    assert.match(violationsOf(root), /no API route/i);
  });
});
