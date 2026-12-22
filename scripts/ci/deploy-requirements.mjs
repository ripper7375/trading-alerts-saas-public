#!/usr/bin/env node
// What a PR needs before it may reach main (and so production). Used by the merge
// gate workflow and by agents. Design:
// docs/superpowers/specs/2026-12-22-merge-gate-design.md
//
//   node scripts/ci/deploy-requirements.mjs [--base origin/main] [--head HEAD]
//                                           [--body-file pr.md]
//
// MERGE_GATE_DB_URL (CI only): read production's _prisma_migrations. Without it
// every new migration counts as not applied.
// Exit: 0 safe, 1 do not merge, 2 the check itself failed.
//
// The PR's files are only ever read as data through git. Nothing is executed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MONEY_SCHEMA = 'money-service/prisma/schema.prisma';
const SERVICES = ['money-service', 'operation-service', 'railway-gateway'];
const WEB_DIRS =
  /^(app|components|config|hooks|lib|middleware|src|types|packages)\//;
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|prisma)$/;
const NOT_DEPLOYED =
  /(^|\/)(__tests__|__mocks__|tests?|e2e)\/|\.(test|spec)\.|(^|\/)jest\./;
const PROVIDED =
  /^(NODE_ENV|CI|PORT|TZ|HOME|PATH|NEXT_RUNTIME|NEXT_PHASE|JEST_WORKER_ID|VERCEL.*|RAILWAY_.*|GITHUB_.*|npm_.*)$/;
const NAME = '([A-Z][A-Z0-9_]*)';
const READS = [
  `process\\.env\\??\\.${NAME}`,
  `process\\.env\\[\\s*['"\`]${NAME}['"\`]\\s*\\]`,
  `\\b\\w*[cC]onfig\\w*\\??\\.(?:get|getOrThrow)(?:<[^>()]*>)?\\(\\s*['"\`]${NAME}['"\`]`,
  `\\benv\\(\\s*["']${NAME}["']\\s*\\)`,
  `os\\.(?:environ(?:\\.get)?|getenv)\\s*[\\[(]\\s*['"]${NAME}['"]`,
  `\\b(?:requireEnv|getEnv|optionalEnv)\\(\\s*['"]${NAME}['"]`,
].map((s) => new RegExp(s, 'g'));
const DESTRUCTIVE =
  /\bDROP\s+(TABLE|COLUMN|TYPE|SCHEMA|VIEW)\b|\bRENAME\b|\bSET\s+NOT\s+NULL\b/i;

function platformOf(path) {
  if (NOT_DEPLOYED.test(path)) return null;
  const service = SERVICES.find((s) => path.startsWith(`${s}/`));
  if (service) return service;
  return WEB_DIRS.test(path) || !path.includes('/') ? 'vercel' : null;
}

function envNames(path, text) {
  const names = new Set();
  if (path.endsWith('.env.example')) {
    for (const m of text.matchAll(new RegExp(`^${NAME}=`, 'gm')))
      names.add(m[1]);
  } else {
    for (const re of READS) for (const m of text.matchAll(re)) names.add(m[1]);
    const destructured =
      /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*process\.env\b/g;
    for (const m of text.matchAll(destructured)) {
      for (const part of m[1].split(',')) {
        const name = part.split(/[:=]/)[0].trim();
        if (/^[A-Z][A-Z0-9_]*$/.test(name)) names.add(name);
      }
    }
  }
  return [...names].filter((n) => !PROVIDED.test(n));
}

const stripSql = (sql) =>
  sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '');

function moneyTables(schema) {
  const tables = new Set();
  for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    tables.add(m[2].match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1]);
  }
  return tables;
}

function grantedTables(sql) {
  const granted = new Set();
  for (const statement of stripSql(sql).split(';')) {
    const m = statement.match(
      /\bGRANT\b[\s\S]*?\bON\s+(?:TABLE\s+)?([\s\S]*?)\bTO\b([\s\S]*)$/i
    );
    if (!m || !/\bmoney_svc\b/.test(m[2])) continue;
    for (const item of m[1].split(',')) {
      granted.add(
        item
          .trim()
          .replace(/^public\./, '')
          .replace(/"/g, '')
      );
    }
  }
  return granted;
}

function confirmations(body) {
  const visible = body
    .replace(/\r/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`/g, '');
  const line =
    /^[ \t]*[-*][ \t]*\[[xX]\][ \t]*(env|destructive|grant)[ \t]+([^:\n]+):[ \t]*\S.*$/gm;
  return new Set(
    [...visible.matchAll(line)].map(
      (m) => `${m[1]} ${m[2].trim().replace(/\s+/g, ' ')}`
    )
  );
}

export function analyze({
  cwd = process.cwd(),
  base = 'origin/main',
  head = 'HEAD',
  body = '',
  applied = null,
}) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  // A missing file and a "no match" grep are answers, not failures.
  const tryGit = (...args) => {
    try {
      return git(...args);
    } catch (error) {
      if (error.status === 1 || error.status === 128) return '';
      throw error;
    }
  };
  git('rev-parse', '--verify', `${base}^{commit}`);
  git('rev-parse', '--verify', `${head}^{commit}`);
  const fork = git('merge-base', base, head).trim();
  const show = (ref, path) => tryGit('show', `${ref}:${path}`);

  const changed = git(
    '-c',
    'core.quotepath=off',
    'diff',
    '--name-status',
    '--no-renames',
    fork,
    head
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status, path] = line.split('\t');
      return { status, path };
    });

  const problems = [];
  const notes = [];
  const ok = confirmations(body);
  const add = (key, text, confirmable = false) => {
    if (!(confirmable && ok.has(key))) problems.push({ key, text });
  };

  // Migrations
  const migrations = [];
  for (const { status, path } of changed) {
    const m = path.match(/^prisma\/migrations\/([^/]+)\/migration\.sql$/);
    if (!m) continue;
    const name = m[1];
    if (status !== 'A') {
      add(
        `edited ${name}`,
        `migration ${name} is already on main and was changed or removed`
      );
      continue;
    }
    if (!/^\d{14}_[A-Za-z0-9_]+$/.test(name)) {
      add(`migration ${name}`, `migration folder name is not valid: ${name}`);
      continue;
    }
    const sql = show(head, path);
    migrations.push({ name, sql });
    if (!applied?.has(name)) {
      add(
        `migration ${name}`,
        applied
          ? `migration ${name} is NOT applied to production`
          : `migration ${name}: production state not checked here`
      );
    }
    if (DESTRUCTIVE.test(stripSql(sql))) {
      add(
        `destructive ${name}`,
        `migration ${name} drops, renames or tightens a column: release in two steps`,
        true
      );
    }
  }

  // Grants for money-service's restricted database role
  const before = moneyTables(show(base, MONEY_SCHEMA));
  const fresh = [...moneyTables(show(head, MONEY_SCHEMA))].filter(
    (t) => !before.has(t)
  );
  if (fresh.length) {
    const granted = new Set(
      migrations.flatMap((m) => [...grantedTables(m.sql)])
    );
    const onBase = tryGit(
      'grep',
      '-l',
      'money_svc',
      base,
      '--',
      'prisma/migrations',
      'prisma/roles'
    );
    for (const entry of onBase.split('\n').filter(Boolean)) {
      const sql = git('show', entry);
      for (const t of grantedTables(sql)) granted.add(t);
    }
    for (const table of fresh) {
      if (granted.has(table)) continue;
      add(
        `grant ${table}`,
        `table ${table} is new to money-service and has no GRANT to money_svc`,
        true
      );
    }
  }
  if (changed.some((c) => c.path === 'prisma/roles/roles.sql')) {
    notes.push(
      'roles.sql changed: a deploy does not run it, the grant must be in a migration'
    );
  }

  // Environment variables, per platform
  const wanted = new Map();
  for (const { status, path } of changed) {
    const platform = platformOf(path);
    const relevant = CODE.test(path) || path.endsWith('.env.example');
    if (status === 'D' || !platform || !relevant) continue;
    if (!wanted.has(platform))
      wanted.set(platform, { names: new Set(), files: [] });
    const entry = wanted.get(platform);
    entry.files.push(path);
    for (const n of envNames(path, show(head, path))) entry.names.add(n);
  }
  for (const [platform, { names, files }] of wanted) {
    const known = new Set();
    const paths =
      platform === 'vercel'
        ? ['.', ...SERVICES.map((s) => `:(exclude)${s}`)]
        : [platform];
    for (const ref of [fork, base]) {
      const lines = tryGit(
        'grep',
        '-I',
        '-e',
        'env',
        '-e',
        'onfig',
        '-e',
        'getOrThrow',
        ref,
        '--',
        ...paths
      );
      for (const line of lines.split('\n')) {
        // "<ref>:<path>:<text>"
        const rest = line.slice(ref.length + 1);
        const colon = rest.indexOf(':');
        const path = rest.slice(0, colon);
        if (colon < 0 || platformOf(path) !== platform) continue;
        if (!CODE.test(path) && !path.endsWith('.env.example')) continue;
        for (const n of envNames(path, rest.slice(colon + 1))) known.add(n);
      }
      // Whole files too, for reads that span lines.
      for (const path of files)
        for (const n of envNames(path, show(ref, path))) known.add(n);
    }
    for (const name of [...names].filter((n) => !known.has(n)).sort()) {
      add(
        `env ${platform} ${name}`,
        `${name} is new for ${platform}: set it there before merging`,
        true
      );
    }
  }

  return { problems, notes, migrations: migrations.map((m) => m.name) };
}

export function verdict({ problems, notes, migrations }) {
  const lines = ['## Merge preflight'];
  lines.push(`Migrations in this PR: ${migrations.join(', ') || 'none'}`);
  for (const p of problems) lines.push(`BLOCKED: ${p.text}  [${p.key}]`);
  for (const n of notes) lines.push(`NOTE: ${n}`);
  lines.push(
    'Check by hand: webhooks, cron jobs, feature flags, third-party dashboards, backfills.'
  );
  lines.push(
    problems.length ? 'VERDICT: DO NOT MERGE' : 'VERDICT: SAFE TO MERGE'
  );
  return lines.join('\n');
}

/** Migration names production records as applied. Never prints the URL. */
function appliedOnProduction(url) {
  try {
    const out = execFileSync(
      'psql',
      [
        url,
        '-X',
        '-At',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }
    );
    return new Set(out.split(/\r?\n/).filter(Boolean));
  } catch {
    // The error object carries the command line, and with it the password.
    throw new Error('could not read _prisma_migrations from production');
  }
}

function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--base') opts.base = value;
    else if (flag === '--head') opts.head = value;
    else if (flag === '--body-file') opts.body = readFileSync(value, 'utf8');
    else throw new Error(`unknown argument ${flag}`);
  }
  const url = process.env.MERGE_GATE_DB_URL?.trim();
  if (url) {
    // Only ask production when there is a migration to look up.
    if (analyze(opts).migrations.length)
      opts.applied = appliedOnProduction(url);
  }
  const result = analyze(opts);
  console.log(verdict(result));
  return result.problems.length ? 1 : 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`merge preflight failed: ${error.message}`);
    process.exitCode = 2;
  }
}
