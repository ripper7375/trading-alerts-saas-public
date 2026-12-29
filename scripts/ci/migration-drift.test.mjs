// Run: node --test scripts/ci/migration-drift.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { drift, inStep, parseRows } from './migration-drift.mjs';

const script = fileURLToPath(new URL('./migration-drift.mjs', import.meta.url));
const row = (name, finished = true, rolledBack = false) => ({
  name,
  finished,
  rolledBack,
});
const clean = { pending: [], failed: [], unknown: [] };

test('every local migration applied is clean', () => {
  assert.deepEqual(drift(['a', 'b'], [row('a'), row('b')]), clean);
});

test('a local migration with no row is pending', () => {
  assert.deepEqual(drift(['a', 'b'], [row('a')]).pending, ['b']);
});

test('an unfinished row is a failed migration, not a pending one', () => {
  const result = drift(['a'], [row('a', false)]);
  assert.deepEqual(result, { ...clean, failed: ['a'] });
});

test('a rolled back migration is pending until it is applied again', () => {
  assert.deepEqual(drift(['a'], [row('a', false, true)]).pending, ['a']);
  assert.deepEqual(drift(['a'], [row('a', false, true), row('a')]), clean);
});

test('a database migration missing from the repository is reported', () => {
  assert.deepEqual(drift(['a'], [row('a'), row('z')]).unknown, ['z']);
});

test('only pending and failed migrations fail the job', () => {
  assert.equal(inStep(clean), true);
  assert.equal(inStep({ ...clean, unknown: ['z'] }), true);
  assert.equal(inStep({ ...clean, pending: ['a'] }), false);
  assert.equal(inStep({ ...clean, failed: ['a'] }), false);
});

test('parseRows reads psql unaligned output', () => {
  assert.deepEqual(parseRows('a|t|f\r\nb|f|t\n'), [
    row('a', true, false),
    row('b', false, true),
  ]);
});

function run(url) {
  return spawnSync(process.execPath, [script], {
    env: { ...process.env, MIGRATIONS_DB_URL: url },
    encoding: 'utf8',
  });
}

test('a missing connection string fails the job', () => {
  const result = run('');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /MIGRATIONS_DB_URL/);
});

test('a failed connection never prints the connection string', () => {
  const result = run('postgresql://someone:s3cret@127.0.0.1:1/none');
  assert.equal(result.status, 2);
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /s3cret|someone|127\.0\.0\.1/
  );
});
