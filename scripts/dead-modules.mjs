// Dead-module report over src/lib.
//
// For every TypeScript module under src/lib, work out whether anything actually
// reaches it. A module is dead when no route, middleware, script or test imports
// it, directly or through another module; a module reached only by tests is dead
// in production (m1.2.1 rule: "a module used only by its own test is still dead").
//
// Usage:  node scripts/dead-modules.mjs [--json] [--check]
//   (default) writes docs/DEAD-CODE.md and prints a summary
//   --json    prints the report as JSON, writes nothing
//   --check   exits 1 when any module is dead or test-only, writes nothing (m1.2.3)
//
// Resolution is deliberately strict: only relative specifiers are followed
// (`./x`, `../x`), which is how every src/lib module is imported. There are no
// path aliases in this project, so no tsconfig reader is needed.
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const ROOTS = ['src', 'tests', 'scripts'];
const SCANNED_EXT = /\.(ts|tsx|mts|astro|mjs|js)$/;
const IMPORT_RE =
  /(?:import|export)[\s\S]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s*['"]([^'"]+)['"]/g;

const toPosix = (p) => p.split(sep).join('/');
/** Path relative to the working directory, POSIX separators. */
const fromCwd = (p) => toPosix(relative(process.cwd(), p));

function walk(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (entry === 'node_modules' || entry === '.wrangler' || entry === 'dist') continue;
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (SCANNED_EXT.test(entry)) out.push(p);
  }
  return out;
}

/** Import specifiers found in one file. */
function specifiersIn(file) {
  const text = readFileSync(file, 'utf8');
  const found = new Set();
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (spec && spec.startsWith('.')) found.add(spec);
  }
  return [...found];
}

/**
 * Files a specifier may resolve to, relative to the importing file.
 * TypeScript-style: exact, then +.ts/.tsx/.astro/.mjs, then a directory index.
 */
function resolutionCandidates(fromFile, spec) {
  const base = resolve(join(fromFile, '..'), spec);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}.astro`, `${base}.mjs`, join(base, 'index.ts')].map(
    fromCwd,
  );
}

// Test files live under src/lib/__tests__ too, but they are entry points, not
// modules: they are scanned as roots and never listed as dead code.
const isTestFile = (f) => f.includes('/__tests__/') || /\.(test|spec)\.ts$/.test(f);

const moduleFiles = walk('src/lib')
  .filter((f) => f.endsWith('.ts'))
  .map(toPosix)
  .filter((f) => !isTestFile(f));
const moduleSet = new Set(moduleFiles);

/** Which module files each source file imports (one hop). */
const importsOf = new Map();
for (const root of ROOTS) {
  for (const file of walk(root).map(toPosix)) {
    const targets = new Set();
    for (const spec of specifiersIn(file)) {
      for (const candidate of resolutionCandidates(file, spec)) {
        if (moduleSet.has(candidate)) targets.add(candidate);
      }
    }
    importsOf.set(file, [...targets]);
  }
}

/**
 * Entry points, grouped by the colour they paint on everything they reach.
 * `src/lib` files that are not under `__tests__` are never entry points: they
 * only count when something above reaches them.
 */
function entryKind(file) {
  if (file.startsWith('tests/')) return 'test';
  if (isTestFile(file)) return 'test';
  if (file.startsWith('scripts/')) return 'operator';
  if (file.startsWith('src/lib/')) return null;
  return 'prod';
}

/** Colour of the strongest thing that reaches a module: prod > operator > test. */
const RANK = { prod: 3, operator: 2, test: 1 };
const reachedBy = new Map();
for (const [file] of importsOf) {
  const kind = entryKind(file);
  if (!kind) continue;
  const seen = new Set();
  const queue = [file];
  while (queue.length > 0) {
    const current = queue.pop();
    for (const target of importsOf.get(current) ?? []) {
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
      const best = reachedBy.get(target);
      if (!best || RANK[kind] > RANK[best.kind]) reachedBy.set(target, { kind, via: file });
    }
  }
}

const rows = moduleFiles
  .map((file) => {
    const hit = reachedBy.get(file);
    const status = hit ? (hit.kind === 'test' ? 'test-only' : 'live') : 'dead';
    const importers = (importsOf.get(file) ?? []).filter((i) => i !== file).sort();
    return { file, status, entry: hit ?? null, importers };
  })
  .sort((a, b) => a.file.localeCompare(b.file));

const counts = {};
for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ generated: new Date().toISOString(), counts, rows }, null, 2));
  process.exit(0);
}

if (process.argv.includes('--check')) {
  const failing = rows.filter((r) => r.status !== 'live');
  console.error(
    `dead-modules: ${counts.live ?? 0} live, ${counts['test-only'] ?? 0} test-only, ${counts.dead ?? 0} dead of ${rows.length}`,
  );
  for (const r of failing) console.error(`  ${r.status.padEnd(9)} ${r.file}`);
  process.exit(failing.length === 0 ? 0 : 1);
}

const lines = [
  '# Dead code in `src/lib`',
  '',
  'Generated by `node scripts/dead-modules.mjs` — do not hand-edit, rerun the script.',
  '',
  '| Status | Meaning |',
  '|---|---|',
  '| `live` | reachable from a page, route, middleware, `src/worker.ts` or a `scripts/` entry point |',
  '| `test-only` | reachable only from tests — dead in production (m1.2.1 rule) |',
  '| `dead` | nothing imports it, directly or transitively |',
  '',
  `Modules: **${rows.length}** — ${counts.live ?? 0} live, ${counts['test-only'] ?? 0} test-only, ${counts.dead ?? 0} dead.`,
  '',
  '| Module | Status | Reached from | Imported by |',
  '|---|---|---|---|',
  ...rows.map((r) => {
    const reached = r.entry ? `\`${r.entry.kind}\` via \`${r.entry.via}\`` : '—';
    const importers = r.importers.length === 0 ? '—' : r.importers.map((i) => `\`${i}\``).join('<br>');
    return `| \`${r.file}\` | ${r.status} | ${reached} | ${importers} |`;
  }),
  '',
];

mkdirSync('docs', { recursive: true });
writeFileSync('docs/DEAD-CODE.md', lines.join('\n'));
console.log(
  `wrote docs/DEAD-CODE.md — ${rows.length} modules: ${counts.live ?? 0} live, ${counts['test-only'] ?? 0} test-only, ${counts.dead ?? 0} dead`,
);
