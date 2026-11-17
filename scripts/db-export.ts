// Full application dump as JSON, with a format version. Local by default.
//
//   pnpm db:export                       → backups/<db>-<timestamp>.json
//   pnpm db:export --out some/file.json
//   pnpm db:export --remote              (needs CLOUDFLARE credentials)
//
// The dump is data, not SQL: it survives a schema that gained a table (unknown
// tables are included, see orderTables) and it can be diffed between two runs.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
	DUMP_FORMAT_VERSION,
	assertDumpShape,
	isInternalTable,
	orderTables,
	type Dump,
} from '../src/lib/db/dump';
import { DB_NAME, query, type Target } from './lib/d1';

const argv = process.argv.slice(2);
const target: Target = argv.includes('--remote') ? 'remote' : 'local';
const outFlag = argv.indexOf('--out');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outPath = outFlag >= 0 ? argv[outFlag + 1] : `backups/${DB_NAME}-${stamp}.json`;

const names = query(
	"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
	target,
).map((r) => String(r.name));
const tables = orderTables(names.filter((n) => !isInternalTable(n)));

if (tables.length === 0) throw new Error(`no tables found in ${DB_NAME} (${target})`);

const dump: Dump = {
	formatVersion: DUMP_FORMAT_VERSION,
	exportedAt: new Date().toISOString(),
	target,
	database: DB_NAME,
	tables: Object.fromEntries(tables.map((t) => [t, query(`SELECT * FROM ${t}`, target)])),
};
assertDumpShape(dump);

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(dump, null, 2));

const counts = tables.map((t) => `${t}=${dump.tables[t].length}`).join(' ');
writeFileSync(`${outPath}.txt`, `${counts}\n`);
console.log(`${outPath} (${target}) — ${counts}`);
