#!/usr/bin/env node
/**
 * Bundle budget: measures what a Next.js build ships and fails when it grew past
 * the limits committed in `bundle-budget.json`, or when something that once
 * made it grow is back.
 *
 *   node scripts/ci/bundle-budget.mjs [--report <file.md>]
 *
 * Run after `next build`. The limits come from CI (Linux); a Windows or macOS
 * build traces other native binaries and reads a little differently.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const MB = 1024 * 1024;

export const MEASURES = {
  pagesFunctionMB: 'Files the pages carry (every page.js trace)',
  routeHandlersFunctionMB: 'Files the API routes carry (every route.js trace)',
  browserJsGzipMB: 'Browser JavaScript, all chunks, gzip',
  nextFolderMB: '.next without cache and source maps',
};

/** Folders that no deployed function should read from. */
const NOT_FOR_DEPLOYMENT = /^(__tests__|seed-code|docs|davintrade-[^/]+)\//;
const DICTIONARY = /(^|\/)lib\/i18n\/dictionaries\/[\w-]+\.json$/;

/** Every file under `dir`; symlinks are not followed, as `du` does not. */
function walk(dir, found = []) {
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

/** The files traced for every `page.js` or every `route.js`, each once. */
function tracedBy(server, entryName) {
  const files = new Map();
  for (const trace of walk(server)) {
    if (!trace.endsWith(`${entryName}.nft.json`)) continue;
    const entry = trace.slice(0, -'.nft.json'.length);
    if (path.basename(entry) !== entryName) continue;
    const listed = JSON.parse(fs.readFileSync(trace, 'utf8')).files;
    const from = path.dirname(trace);
    for (const file of [entry, ...listed.map((f) => path.resolve(from, f))]) {
      let real;
      let stat;
      try {
        real = fs.realpathSync(file);
        stat = fs.statSync(real);
      } catch {
        continue; // traced but absent: nothing is shipped for it
      }
      if (stat.isFile()) files.set(real, stat.size);
    }
  }
  return files;
}

/**
 * Server chunks that hold a dictionary. The server reads dictionaries from disk
 * (`lib/i18n/get-dictionary.ts`); an import of one bundles it again. Thai texts
 * stand for the whole set, as no other source holds many of them.
 */
function chunksWithDictionaries(root, server) {
  const dictionary = JSON.parse(
    fs.readFileSync(path.join(root, 'lib/i18n/dictionaries/th.json'), 'utf8')
  );
  const samples = Object.values(dictionary)
    .filter(
      (text) =>
        typeof text === 'string' &&
        text.length >= 20 &&
        /[\u0E00-\u0E7F]/.test(text) &&
        !/["'\\\n\r`]/.test(text) // would be escaped inside a chunk
    )
    .slice(0, 30);
  if (samples.length < 10) {
    throw new Error('too few Thai texts in th.json to look for copies');
  }
  return walk(server).filter((file) => {
    if (!file.endsWith('.js')) return false;
    const text = fs.readFileSync(file, 'utf8');
    const held = samples.filter((sample) => text.includes(sample)).length;
    return held * 2 > samples.length;
  });
}

export function measure(rootDir) {
  const next = path.join(rootDir, '.next');
  if (!fs.existsSync(path.join(next, 'server'))) {
    throw new Error(`no build in ${next}: run next build first`);
  }
  const root = fs.realpathSync(rootDir);
  const server = path.join(root, '.next', 'server');
  const relative = (file) =>
    path.relative(root, file).split(path.sep).join('/');

  const pages = tracedBy(server, 'page.js');
  const routes = tracedBy(server, 'route.js');
  const total = (files) =>
    [...files.values()].reduce((sum, size) => sum + size, 0) / MB;

  const browserJs = walk(path.join(root, '.next', 'static'))
    .filter((file) => file.endsWith('.js'))
    .reduce((sum, file) => sum + gzipSync(fs.readFileSync(file)).length, 0);

  const cache = path.join(root, '.next', 'cache') + path.sep;
  const folder = walk(path.join(root, '.next'))
    .filter((file) => !file.startsWith(cache) && !file.endsWith('.map'))
    .reduce((sum, file) => sum + fs.statSync(file).size, 0);

  return {
    pagesFunctionMB: total(pages),
    routeHandlersFunctionMB: total(routes),
    browserJsGzipMB: browserJs / MB,
    nextFolderMB: folder / MB,
    pageTraces: pages.size,
    routeTraces: routes.size,
    dictionariesInRoutes: [...routes.keys()]
      .map(relative)
      .filter((file) => DICTIONARY.test(file)),
    bundledDictionaries: chunksWithDictionaries(root, server).map(relative),
    notForDeployment: [...new Set([...pages.keys(), ...routes.keys()])]
      .map(relative)
      .filter((file) => NOT_FOR_DEPLOYMENT.test(file)),
  };
}

const list = (files) =>
  files.slice(0, 3).join(', ') +
  (files.length > 3 ? ` and ${files.length - 3} more` : '');

export function check(measured, budget) {
  const violations = [];
  const rows = Object.entries(MEASURES).map(([key, label]) => {
    const value = measured[key];
    const limit = budget[key];
    const ok = typeof limit === 'number' && value <= limit;
    if (typeof limit !== 'number') {
      violations.push(`${key}: bundle-budget.json sets no limit`);
    } else if (!ok) {
      violations.push(
        `${key}: ${value.toFixed(2)} MB is over the limit of ${limit} MB`
      );
    }
    return { key, label, value, limit, ok };
  });

  if (measured.pageTraces === 0) violations.push('found no page to measure');
  if (measured.routeTraces === 0) {
    violations.push('found no API route to measure');
  }
  if (measured.dictionariesInRoutes.length > 0) {
    violations.push(
      `an API route traces dictionaries (${list(measured.dictionariesInRoutes)}): ` +
        'do not reach lib/i18n/get-dictionary.ts from a route handler'
    );
  }
  if (measured.bundledDictionaries.length > 0) {
    violations.push(
      `a dictionary is bundled into ${list(measured.bundledDictionaries)}: ` +
        'the server must read it from disk, not import it'
    );
  }
  if (measured.notForDeployment.length > 0) {
    violations.push(
      `traced for deployment: ${list(measured.notForDeployment)}: ` +
        'add it to outputFileTracingExcludes in next.config.js'
    );
  }
  return { rows, violations };
}

export function report({ rows, violations }) {
  const lines = [
    '## 📦 Bundle budget',
    '',
    violations.length === 0 ? '✅ Within budget' : '❌ Over budget',
    '',
    '| Measure | Now | Limit | |',
    '| --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.label} | ${row.value.toFixed(2)} MB | ${row.limit ?? '—'} MB | ${row.ok ? '✅' : '❌'} |`
    ),
  ];
  if (violations.length > 0) {
    lines.push(
      '',
      ...violations.map((violation) => `- ${violation}`),
      '',
      'Fix what is listed. A size limit that has to grow is raised in `bundle-budget.json`, in this pull request, with the reason.'
    );
  }
  return lines.join('\n') + '\n';
}

function main(args) {
  const root = process.cwd();
  const budget = JSON.parse(
    fs.readFileSync(path.join(root, 'bundle-budget.json'), 'utf8')
  );
  const measured = measure(root);
  const result = check(measured, budget);
  const markdown = report(result);
  const at = args.indexOf('--report');
  if (at >= 0) fs.writeFileSync(args[at + 1], markdown);
  console.log(markdown);
  console.log(
    'measured ' +
      JSON.stringify(
        Object.fromEntries(
          Object.keys(MEASURES).map((key) => [key, +measured[key].toFixed(2)])
        )
      )
  );
  if (result.violations.length > 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
