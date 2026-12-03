// Every finished game in one set of tables, for analysis:
//
//   npm run export-games                 reads games/finished, writes analytics/
//   npm run export-games -- <from> <to>  other folders
//
// The server saves each game to games/finished when it ends. The tables are the same as in the
// download at the end of a game (see src/game/export.ts), stacked: one file per table, every row
// starting with the game's id. Games are read, never changed.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import cardData from "../data/cards.json" with { type: "json" };
import type { Card } from "../src/cards/types.js";
import { EXPORT_FORMAT, exportTables, README, type GameExport } from "../src/game/export.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const from = process.argv[2] ?? join(process.env.GAMES_DIR ?? join(root, "games"), "finished");
const to = process.argv[3] ?? join(root, "analytics");

let files: string[] = [];
try { files = readdirSync(from).filter((f) => f.endsWith(".json")).sort(); } catch { /* no folder yet */ }
const games: GameExport[] = [];
for (const f of files) {
  try {
    const x = JSON.parse(readFileSync(join(from, f), "utf8")) as GameExport;
    if (x.format !== EXPORT_FORMAT) { console.warn(`Skipped ${f}: not a game export.`); continue; }
    games.push(x);
  } catch (e) {
    console.warn(`Skipped ${f}: ${(e as Error).message}`);
  }
}
if (!games.length) {
  console.log(`No finished games in ${from} yet. They appear there when a game ends.`);
  process.exit(0);
}
const catalog = new Map((cardData.cards as unknown as Card[]).map((c) => [c.id, c]));
mkdirSync(to, { recursive: true });
for (const [name, text] of Object.entries(exportTables(games, catalog))) writeFileSync(join(to, name), text);
writeFileSync(join(to, "README.txt"), README);
console.log(`${games.length} game${games.length > 1 ? "s" : ""} exported to ${to}`);
