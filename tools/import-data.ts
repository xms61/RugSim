// npm run import-data [-- <path to GameData.db>]
// Reads The Bazaar's local GameData.db and writes data/game-data.json, which git ignores
// (docs/design-docs/game-data-stays-local.md). Needs Node 24: node:sqlite and type stripping are built in.
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { type RawTables, transformGameData } from '../src/data/gameData.ts';

const DEFAULT_DB = join(homedir(), 'AppData', 'LocalLow', 'Tempo Storm', 'The Bazaar', 'prod', 'cache', 'GameData.db');
const OUTPUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'game-data.json');

function fail(message: string): never {
  console.error(`import-data: ${message}`);
  process.exit(1);
}

function readTable(db: DatabaseSync, table: string): unknown[] {
  const rows = db.prepare(`SELECT Data FROM ${table}`).all() as { Data: Uint8Array | string }[];
  return rows.map((row) =>
    JSON.parse(typeof row.Data === 'string' ? row.Data : Buffer.from(row.Data).toString('utf8')),
  );
}

const dbPath = resolve(process.argv[2] ?? DEFAULT_DB);
if (!statSync(dbPath, { throwIfNoEntry: false })?.isFile()) {
  fail(
    `no game data file at ${dbPath}. Start The Bazaar once so it downloads GameData.db, or pass the file's path: npm run import-data -- <path>`,
  );
}

let raw: RawTables;
let db: DatabaseSync | undefined;
try {
  db = new DatabaseSync(dbPath, { readOnly: true });
  raw = {
    cards: readTable(db, 'cards'),
    monsters: readTable(db, 'monsters'),
    gameModes: readTable(db, 'game_modes'),
    levelUps: readTable(db, 'level_ups'),
  };
} catch (error) {
  fail(`could not read ${dbPath}: ${(error as Error).message}. Is it The Bazaar's GameData.db?`);
} finally {
  db?.close();
}

const { data, problems } = transformGameData(raw);
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(data));

console.log(`Read ${dbPath}`);
console.log(
  `Wrote ${OUTPUT}: ${data.items.length} items, ${data.skills.length} skills, ${data.monsters.length} monsters, ` +
    `${data.encounters.length} combat encounters, ${data.levelHealth.length} levels`,
);
if (problems.length > 0) {
  console.log(`Skipped ${problems.length} rows the data can't support:`);
  for (const problem of problems) console.log(`  ${problem}`);
}
