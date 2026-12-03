// Every finished game in one set of tables, for analysis:
//
//   npm run export-games                 reads games/finished, writes analytics/
//   npm run export-games -- <from> <to>  other folders
//   DATABASE_URL=postgres://… npm run export-games   reads the finished games from the online server's database
//                                        (or put "databaseUrl" in config.json)
//
// The server saves each game when it ends (games/finished, or the database online). The tables are the same as in the
// download at the end of a game (see src/game/export.ts), stacked: one file per table, every row
// starting with the game's id. Games are read, never changed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import cardData from "../data/cards.json" with { type: "json" };
import type { Card } from "../src/cards/types.js";
import { EXPORT_FORMAT, exportTables, README, type GameExport } from "../src/game/export.js";
import { openStorage } from "../server/storage.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const configPath = join(root, "config.json");
const config: { databaseUrl?: string } = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {};
if (!process.env.DATABASE_URL && config.databaseUrl) process.env.DATABASE_URL = config.databaseUrl;
const gamesDir = process.argv[2] ? join(process.argv[2], "..") : process.env.GAMES_DIR ?? join(root, "games");
const to = process.argv[3] ?? join(root, "analytics");

const storage = openStorage(gamesDir);
const games: GameExport[] = (await storage.finished()).filter((x) => {
  if (x.format === EXPORT_FORMAT) return true;
  console.warn(`Skipped ${x.id ?? "a game"}: not a game export.`);
  return false;
});
await storage.close();
if (!games.length) {
  console.log(`No finished games in ${storage.where} yet. They appear there when a game ends.`);
  process.exit(0);
}
const catalog = new Map((cardData.cards as unknown as Card[]).map((c) => [c.id, c]));
mkdirSync(to, { recursive: true });
for (const [name, text] of Object.entries(exportTables(games, catalog))) writeFileSync(join(to, name), text);
writeFileSync(join(to, "README.txt"), README);
console.log(`${games.length} game${games.length > 1 ? "s" : ""} from ${storage.where} exported to ${to}`);
