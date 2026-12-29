// Compares prisma/migrations/ with what production records in
// _prisma_migrations, for .github/workflows/check-production-migrations.yml.
//
// Why not `prisma migrate status`: it reads every column of that table, and the
// job holds only the merge_gate_ro role (prisma/roles/merge-gate-role.sql),
// which can read three. Keep the query inside those three.
//
// MIGRATIONS_DB_URL: connection string of that role. Never printed.
// Exit: 0 in step, 1 drift, 2 could not check.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIGRATIONS = 'prisma/migrations';
const QUERY =
  'SELECT migration_name, finished_at IS NOT NULL, rolled_back_at IS NOT NULL FROM "_prisma_migrations"';

export function parseRows(output) {
  return output
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [name, finished, rolledBack] = line.split('|');
      return {
        name,
        finished: finished === 't',
        rolledBack: rolledBack === 't',
      };
    });
}

export function drift(local, rows) {
  const live = rows.filter((r) => !r.rolledBack);
  const applied = new Set(live.filter((r) => r.finished).map((r) => r.name));
  const failed = new Set(
    live.filter((r) => !r.finished && !applied.has(r.name)).map((r) => r.name)
  );
  const known = new Set(local);
  return {
    pending: local.filter((n) => !applied.has(n) && !failed.has(n)),
    failed: [...failed].sort(),
    unknown: [...applied, ...failed].filter((n) => !known.has(n)).sort(),
  };
}

// `unknown` is reported without failing, as `prisma migrate status` does:
// applying a migration before merging it (merge-preflight) leaves that state.
export function inStep({ pending, failed }) {
  return !pending.length && !failed.length;
}

function localMigrations() {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter(
      (e) =>
        e.isDirectory() && existsSync(join(MIGRATIONS, e.name, 'migration.sql'))
    )
    .map((e) => e.name)
    .sort();
}

function databaseRows(url) {
  try {
    return parseRows(
      execFileSync(
        'psql',
        [url, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', QUERY],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }
      )
    );
  } catch {
    // The error carries the command line, and psql's own message the address.
    throw new Error('could not read _prisma_migrations from production');
  }
}

function main() {
  const url = process.env.MIGRATIONS_DB_URL?.trim();
  if (!url) throw new Error('MIGRATIONS_DB_URL is not set');
  const local = localMigrations();
  if (!local.length) throw new Error(`no migrations found in ${MIGRATIONS}`);
  const result = drift(local, databaseRows(url));

  console.log(`${local.length} migrations in ${MIGRATIONS}`);
  for (const [key, title] of [
    ['pending', 'Not yet applied to production'],
    ['failed', 'Started on production and never finished'],
    ['unknown', 'Note: recorded on production but not in the repository'],
  ])
    if (result[key].length)
      console.log(`${title}:\n  ${result[key].join('\n  ')}`);

  if (!inStep(result)) return 1;
  console.log('Every migration in the repository is applied.');
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`migration check failed: ${error.message}`);
    process.exitCode = 2;
  }
}
