// Run: node --test scripts/ci/deploy-requirements.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { analyze, verdict } from './deploy-requirements.mjs';

const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const BASE = {
  'lib/a.ts': 'export const a = process.env.EXISTING_ONE;\n',
  'money-service/src/a.ts': "config.get<string>('MONEY_OLD');\n",
  'money-service/prisma/schema.prisma': 'model Old {\n  id String @id\n}\n',
  'prisma/migrations/20260101000000_init/migration.sql':
    'CREATE TABLE "Old" (id text);\nGRANT ALL PRIVILEGES ON TABLE "Old" TO money_svc;\n',
};

/** Base commit on `main`, then `change` committed on a branch. */
function repo(change) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  made.push(dir);
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@example.test');
  git('config', 'user.name', 't');
  git('config', 'core.autocrlf', 'false');
  write(BASE);
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('checkout', '-qb', 'pr');
  write(change);
  git('add', '-A');
  git('commit', '-qm', 'pr');
  return dir;
}

const run = (change, opts = {}) =>
  analyze({ cwd: repo(change), base: 'main', head: 'pr', ...opts });
const keys = (r) => r.problems.map((p) => p.key).sort();

const SQL = 'prisma/migrations/20270101000000_x/migration.sql';

test('a documentation change is safe', () => {
  const r = run({ 'docs/a.md': 'process.env.NOT_CODE\n' });
  assert.deepEqual(keys(r), []);
  assert.match(verdict(r), /SAFE TO MERGE/);
});

test('a new migration blocks until production records it', () => {
  const change = { [SQL]: 'ALTER TABLE "Old" ADD COLUMN "n" text;\n' };
  assert.deepEqual(keys(run(change)), ['migration 20270101000000_x']);
  assert.deepEqual(keys(run(change, { applied: new Set() })), [
    'migration 20270101000000_x',
  ]);
  const done = run(change, { applied: new Set(['20270101000000_x']) });
  assert.deepEqual(keys(done), []);
});

test('a ticked line never stands in for an unapplied migration', () => {
  const r = run(
    { [SQL]: 'SELECT 1;\n' },
    { body: '- [x] migration 20270101000000_x: applied' }
  );
  assert.deepEqual(keys(r), ['migration 20270101000000_x']);
});

test('editing a migration that is on main always blocks', () => {
  const r = run({
    'prisma/migrations/20260101000000_init/migration.sql': 'SELECT 1;\n',
  });
  assert.deepEqual(keys(r), ['edited 20260101000000_init']);
});

test('destructive SQL needs a ticked line, and comments do not count', () => {
  const applied = new Set(['20270101000000_x']);
  const change = { [SQL]: 'ALTER TABLE "Old" DROP COLUMN "id";\n' };
  assert.deepEqual(keys(run(change, { applied })), [
    'destructive 20270101000000_x',
  ]);
  const body = '- [x] destructive 20270101000000_x: no code reads it';
  assert.deepEqual(keys(run(change, { applied, body })), []);
  const commented = { [SQL]: '-- DROP TABLE "Old";\nSELECT 1;\n' };
  assert.deepEqual(keys(run(commented, { applied })), []);
});

test('a new money-service table needs a grant', () => {
  const applied = new Set(['20270101000000_x']);
  const schema =
    'model Old {\n  id String @id\n}\nmodel Fresh {\n  id String @id\n  @@map("fresh_rows")\n}\n';
  const change = {
    'money-service/prisma/schema.prisma': schema,
    [SQL]: 'CREATE TABLE "fresh_rows" (id text);\n',
  };
  assert.deepEqual(keys(run(change, { applied })), ['grant fresh_rows']);
  const granted = {
    ...change,
    [SQL]:
      'CREATE TABLE "fresh_rows" (id text);\nGRANT SELECT, INSERT ON TABLE "fresh_rows" TO money_svc;\n',
  };
  assert.deepEqual(keys(run(granted, { applied })), []);
});

test('new variable names are reported per platform', () => {
  const r = run({
    'lib/b.ts':
      'process.env.EXISTING_ONE; process.env.NEW_WEB; process.env.NODE_ENV;\n',
    'money-service/src/b.ts':
      "this.configService.getOrThrow(\n  'NEW_MONEY'\n); process.env.EXISTING_ONE;\n",
    'operation-service/.env.example': 'NEW_OPS=\n# OPTIONAL_ONE=\n',
    'railway-gateway/x.py': "os.environ.get('NEW_PY')\n",
    'lib/b.test.ts': 'process.env.TEST_ONLY;\n',
  });
  assert.deepEqual(keys(r), [
    'env money-service EXISTING_ONE',
    'env money-service NEW_MONEY',
    'env operation-service NEW_OPS',
    'env railway-gateway NEW_PY',
    'env vercel NEW_WEB',
  ]);
});

test('destructuring and bracket reads are seen', () => {
  const r = run({
    'app/c.ts':
      "const { FROM_D, OTHER_D: o } = process.env;\nprocess.env['FROM_B'];\n",
  });
  assert.deepEqual(keys(r), [
    'env vercel FROM_B',
    'env vercel FROM_D',
    'env vercel OTHER_D',
  ]);
});

test('only a ticked line outside comments and code fences confirms', () => {
  const change = { 'lib/b.ts': 'process.env.NEW_WEB;\n' };
  const no = [
    '- [ ] env vercel NEW_WEB: verified',
    '<!-- - [x] env vercel NEW_WEB: verified -->',
    '```\n- [x] env vercel NEW_WEB: verified\n```',
    '- [x] env vercel NEW_WEB:',
    '- [x] env money-service NEW_WEB: verified',
  ];
  for (const body of no) {
    assert.deepEqual(keys(run(change, { body })), ['env vercel NEW_WEB'], body);
  }
  const body =
    'x\r\n- [x] env vercel `NEW_WEB`: verified present 2026-12-22\r\n';
  assert.deepEqual(keys(run(change, { body })), []);
});

test('commits made on main after the branch point are not the PR', () => {
  const dir = repo({ 'docs/a.md': 'x\n' });
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  git('checkout', '-q', 'main');
  writeFileSync(join(dir, 'lib/a.ts'), 'process.env.ADDED_ON_MAIN;\n');
  git('commit', '-qam', 'later');
  const r = analyze({ cwd: dir, base: 'main', head: 'pr' });
  assert.deepEqual(keys(r), []);
});
