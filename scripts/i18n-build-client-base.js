#!/usr/bin/env node
/**
 * Regenerates lib/i18n/generated/en-GB.client.json: the base dictionary every
 * visitor downloads (lib/i18n/client-dictionaries.ts). It is en-GB without the
 * entries `t()` does not need:
 *
 *   - a key that is its own English text (`"Sign In": "Sign In"`): a miss
 *     answers with the key;
 *   - a dotted key whose English is the `t()` fallback everywhere the source
 *     names it (`t('nav.home', 'Home')`): a miss answers with the fallback.
 *
 * An entry stays whenever leaving it out could change an answer: see
 * `mustKeep()`. lib/i18n/dictionaries/en-GB.json stays the complete file
 * (server rendering, translation tooling) and is where texts are edited;
 * __tests__/lib/i18n/client-base-dictionary.test.ts fails when the generated
 * file is stale.
 *
 * Usage:
 *   node scripts/i18n-build-client-base.js          write the file
 *   node scripts/i18n-build-client-base.js --check  exit 1 if it is stale
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');
const DICT_FILE = path.join(ROOT, 'lib', 'i18n', 'dictionaries', 'en-GB.json');
const OUTPUT_FILE = path.join(
  ROOT,
  'lib',
  'i18n',
  'generated',
  'en-GB.client.json'
);

/** Where a key can be named. */
const SOURCES = [
  'app',
  'components',
  'hooks',
  'lib',
  'config',
  'types',
  'packages',
  'proxy.ts',
  'middleware.ts',
];
const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  '.next',
  '__tests__',
  'generated',
]);

/** `nav.`, `nav.item_`: the start of a key that the code completes. */
const KEY_PREFIX = /^[a-z][A-Za-z0-9_]*\.(?:[A-Za-z0-9_.-]*[._-])?$/;
/** `.title` in `${namespace}.title`. */
const KEY_SUFFIX = /^\.[A-Za-z0-9_.-]+$/;
const DOTTED_KEY = /^[a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_-]+)+$/;

function readSources() {
  const files = [];
  const add = (file) => {
    const name = path.relative(ROOT, file).split(path.sep).join('/');
    // The JSON under lib/i18n is dictionaries and copies of them, not usage.
    if (/^lib\/i18n\/.*\.json$/.test(name)) return;
    if (!/\.(?:tsx?|json)$/.test(name)) return;
    files.push({ name, text: fs.readFileSync(file, 'utf8') });
  };
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) walk(full);
      } else {
        add(full);
      }
    }
  };
  for (const source of SOURCES) {
    const full = path.join(ROOT, source);
    if (!fs.existsSync(full)) continue;
    if (fs.statSync(full).isDirectory()) walk(full);
    else add(full);
  }
  return files;
}

/**
 * How the source names texts.
 *
 * @returns {{
 *   calls: { key: string, fallback?: string, computed: boolean }[],
 *   references: Set<string>,
 *   prefixes: Set<string>,
 *   suffixes: Set<string>,
 * }} `calls` are `t()`/`dt()` with a literal key. `references` are all the
 * other strings: anything in them may reach `t()` with no fallback.
 */
function scanSource(files) {
  const calls = [];
  const references = new Set();
  const prefixes = new Set();
  const suffixes = new Set();

  const addReference = (text) => {
    references.add(text);
    if (KEY_PREFIX.test(text)) prefixes.add(text);
  };

  for (const { name, text } of files) {
    if (name.endsWith('.json')) {
      for (const [, string] of text.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        addReference(string);
      }
      continue;
    }

    const source = ts.createSourceFile(
      name,
      text,
      ts.ScriptTarget.Latest,
      true,
      name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    /** Keys whose call carries its own English, so is not a bare reference. */
    const withFallback = new Set();

    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === 't' || node.expression.text === 'dt')
      ) {
        const [key, fallback] = node.arguments;
        if (key && ts.isStringLiteralLike(key)) {
          const literal = fallback && ts.isStringLiteralLike(fallback);
          calls.push({
            key: key.text,
            fallback: literal ? fallback.text : undefined,
            computed: Boolean(fallback) && !literal,
          });
          if (literal) withFallback.add(key);
        }
      }
      if (ts.isStringLiteralLike(node) && !withFallback.has(node)) {
        addReference(node.text);
        const parent = node.parent;
        if (
          ts.isBinaryExpression(parent) &&
          parent.operatorToken.kind === ts.SyntaxKind.PlusToken &&
          parent.left === node &&
          node.text.includes('.')
        ) {
          prefixes.add(node.text);
        }
      }
      if (ts.isJsxText(node) && node.text.trim()) {
        addReference(node.text.trim());
      }
      if (ts.isTemplateExpression(node)) {
        const head = node.head.text;
        const tail = node.templateSpans[node.templateSpans.length - 1].literal;
        if (/^[a-z][A-Za-z0-9_]*\.[A-Za-z0-9_.-]*$/.test(head)) {
          prefixes.add(head);
        } else if (head === '' && KEY_SUFFIX.test(tail.text)) {
          suffixes.add(tail.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  return { calls, references, prefixes, suffixes };
}

const normalise = (key) => key.toLowerCase().replace(/[^a-z0-9]/g, '_');

/**
 * `translate()` (lib/i18n/translate.ts) tries the key, the trimmed key, then
 * the normalised key. An entry it could reach by one of the last two, from this
 * spelling or another, has to stay.
 */
function mustKeep(dictionary, key) {
  const normalised = normalise(key);
  return (
    key !== key.trim() ||
    // `codes` also answers t('Codes').
    normalised === key ||
    // Without "Affiliates", t('Affiliates') would find "affiliates".
    (Object.prototype.hasOwnProperty.call(dictionary, normalised) &&
      dictionary[normalised] !== dictionary[key])
  );
}

function buildClientBase(dictionary, usage) {
  const { calls, references, prefixes, suffixes } = usage;
  const callsByKey = new Map();
  for (const call of calls) {
    if (!callsByKey.has(call.key)) callsByKey.set(call.key, []);
    callsByKey.get(call.key).push(call);
  }
  const prefixList = [...prefixes];
  const suffixList = [...suffixes];

  const isItsOwnText = (key, value) =>
    value === key &&
    (callsByKey.get(key) ?? []).every(
      (call) =>
        !call.computed &&
        (call.fallback === undefined || call.fallback === value)
    );

  const isInTheSource = (key, value) =>
    DOTTED_KEY.test(key) &&
    !references.has(key) &&
    !prefixList.some((prefix) => key.startsWith(prefix)) &&
    !suffixList.some((suffix) => key.endsWith(suffix)) &&
    callsByKey.has(key) &&
    callsByKey.get(key).every((call) => call.fallback === value);

  const base = {};
  for (const [key, value] of Object.entries(dictionary)) {
    const redundant = isItsOwnText(key, value) || isInTheSource(key, value);
    if (!redundant || mustKeep(dictionary, key)) base[key] = value;
  }
  return base;
}

function serialise(dictionary) {
  return JSON.stringify(dictionary, null, 2) + '\n';
}

function main() {
  const dictionary = JSON.parse(fs.readFileSync(DICT_FILE, 'utf8'));
  const base = buildClientBase(dictionary, scanSource(readSources()));
  const text = serialise(base);
  const relative = path.relative(ROOT, OUTPUT_FILE);
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUTPUT_FILE)
      ? fs.readFileSync(OUTPUT_FILE, 'utf8').replace(/\r\n/g, '\n')
      : null;
    if (current !== text) {
      console.error(
        `${relative} is stale. Run: node scripts/i18n-build-client-base.js`
      );
      process.exit(1);
    }
    console.log(`${relative} is up to date.`);
    return;
  }
  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, text);
  console.log(
    `Wrote ${relative} (${Object.keys(base).length} of ${Object.keys(dictionary).length} keys).`
  );
}

if (require.main === module) main();

module.exports = { buildClientBase, scanSource, readSources, serialise };
