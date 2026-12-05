// Simulation mode: plays thousands of games between bots and writes a balance report.
//
//   npm run simulate                          1000 games, 4 smart bots, all 5 Eras
//   npm run simulate -- --games 5000          more games
//   npm run simulate -- --bots mixed          2 smart + 2 random bots per table (checks the bots themselves)
//   npm run simulate -- --bots versus         2 smart (haggling) + 2 basic (simple trades) bots: checks the traders
//   npm run simulate -- --bots smart,basic,basic,basic   any line-up (seats turn from one game to the next)
//   npm run simulate -- --seed 42             the same games again (each run prints its seed)
//   npm run simulate -- --players 3           3 players (4 Eras: the first ones in the list)
//   npm run simulate -- --workers 4           how many processor cores to use (default: all but one)
//   npm run simulate -- --cards other.json    another cards.json (from npm run import-cards)
//   npm run simulate -- --from sim/<folder>   rebuild that run's report from its saved games, without playing again
//   npm run simulate -- --from sim/<folder> --focus "Temple Bell, Spear of Mercy"
//                                             a page per artefact: its best, median and worst sales, trades, negotiations
//                                             (--focus also works on a new run)
//
// Writes sim/<date-time>/: report.html (open it in a browser), cards.csv, sets.csv, eras.csv, games.csv, summary.json,
// and games.json.gz (every game's record, for --from).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Card } from "../src/cards/types.js";
import { BOT_KINDS, type BotKind } from "../src/sim/bots.js";
import { playGame, seatBots, type GameRecord, type SimOptions } from "../src/sim/game.js";
import { findCards, focusHtml } from "../src/sim/focus.js";
import { reportHtml } from "../src/sim/report.js";
import { computeStats, statsCsv } from "../src/sim/stats.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith("--")) args.set(a.slice(2), process.argv[i + 1]?.startsWith("--") || process.argv[i + 1] === undefined ? "true" : process.argv[++i]);
}
const num = (k: string, d: number) => (args.has(k) ? Number(args.get(k)) : d);
const games = num("games", 1000);
const botsArg = args.get("bots") ?? "smart";
const lineUp = botsArg === "versus" ? ["smart", "basic", "smart", "basic"] : botsArg.includes(",") ? botsArg.split(",") : null;
const players = lineUp ? lineUp.length : num("players", 4);
const seed = num("seed", Math.floor(Math.random() * 1e6));
const workers = Math.max(1, Math.min(num("workers", Math.max(1, availableParallelism() - 1)), Math.ceil(games / 10)));
const kind = botsArg;
for (const k of lineUp ?? [botsArg]) if (![...BOT_KINDS, "mixed"].includes(k)) throw new Error(`--bots must be smart, basic, random, mixed, versus or a list like smart,basic,smart,basic (not ${k})`);
const cardsPath = args.get("cards") ?? join(root, "data", "cards.json");
const data = JSON.parse(readFileSync(cardsPath, "utf8")) as { version: string | null; cards: Card[] };
const from = args.get("from");
const focusArg = args.get("focus");
const focus = focusArg ? findCards(focusArg, data.cards) : { found: [], missing: [] };
if (focus.missing.length) {
  console.error(`--focus: no artefact called ${focus.missing.map((x) => `"${x}"`).join(", ")}. Use the English name or the id (as in cards.csv), separated by commas.`);
  process.exit(1);
}
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
const out = args.get("out") ?? from ?? join(root, "sim", stamp);
// "mixed" and line-ups are resolved for each game (seatBots)
const opts: SimOptions = {
  cards: data.cards, version: data.version, tradeRounds: num("rounds", 6), rotate: !!lineUp,
  bots: (lineUp ?? Array.from({ length: players }, () => kind)) as BotKind[],
};

const t0 = Date.now();
const records: GameRecord[] = from ? JSON.parse(gunzipSync(readFileSync(join(from, "games.json.gz"))).toString()) : await simulate();
records.sort((a, b) => a.seed - b.seed);

const stats = computeStats(records, data.cards);
mkdirSync(out, { recursive: true });
for (const [name, text] of Object.entries(statsCsv(stats, records))) writeFileSync(join(out, name), text);
if (!from) writeFileSync(join(out, "games.json.gz"), gzipSync(JSON.stringify(records)));
writeFileSync(join(out, "summary.json"), JSON.stringify({ ...stats.summary, seed: from ? undefined : seed, bots: kind, cards: cardsPath, version: data.version }, null, 2));
const date = new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
for (const c of focus.found) writeFileSync(join(out, `focus-${c.id}.html`), focusHtml(c, records, data.cards, stats.cards.find((x) => x.id === c.id), { date, version: data.version }));
// every focus page in the folder (from this call or earlier ones) gets a link in the report
const focusPages = readdirSync(out).filter((f) => /^focus-.+\.html$/.test(f)).map((file) => ({ file, name: data.cards.find((c) => `focus-${c.id}.html` === file)?.name ?? file }));
writeFileSync(join(out, "report.html"), reportHtml(stats, { title: "Turnabout Auction balance report", version: data.version, date, focus: focusPages }));
const s = stats.summary;
console.log(`${from ? "Rebuilt" : `Done in ${Math.round((Date.now() - t0) / 1000)} s`}. Winner's gold ${Math.round(s.winnerGold)}, ${s.tradesPerGame.toFixed(1)} trades per game, ${s.errors} refused moves.`);
console.log(`Report: ${join(out, "report.html")}`);
for (const c of focus.found) console.log(`Focus on ${c.name}: ${join(out, `focus-${c.id}.html`)}`);

async function simulate(): Promise<GameRecord[]> {
  console.log(`Simulating ${games} games: ${players} ${kind} bots, cards ${data.version ?? "?"}, seed ${seed}, ${workers} worker${workers > 1 ? "s" : ""}.`);
  const seeds = Array.from({ length: games }, (_, i) => seed + i);
  const batch = Math.max(1, Math.min(25, Math.ceil(games / (workers * 4))));
  const done: GameRecord[] = [];
  let next = 0;
  let shown = 0;
  await new Promise<void>((finished) => {
    let running = workers;
    for (let w = 0; w < workers; w++) {
      const worker = new Worker(new URL("../src/sim/worker.ts", import.meta.url), { workerData: opts, execArgv: process.execArgv });
      const feed = () => {
        if (next >= seeds.length) { worker.postMessage("stop"); return; }
        worker.postMessage({ seeds: seeds.slice(next, next + batch) });
        next += batch;
      };
      worker.on("message", (rs: GameRecord[]) => {
        done.push(...rs);
        const now = Date.now();
        if (now - shown > 2000 || done.length === games) {
          shown = now;
          const per = (now - t0) / done.length;
          process.stdout.write(`\r  ${done.length}/${games} games · ${Math.round(((games - done.length) * per) / 1000)} s left   `);
        }
        feed();
      });
      worker.on("error", (e: Error) => console.warn(`\n  A worker stopped (${e.message}); its games will run here instead.`));
      worker.on("exit", () => { if (--running === 0) finished(); });
      feed();
    }
  });
  process.stdout.write("\n");
  // games a worker couldn't play (if workers can't start on this computer): play them here, one by one
  const have = new Set(done.map((x) => x.seed));
  const missing = seeds.filter((x) => !have.has(x));
  if (missing.length) {
    console.log(`  Playing ${missing.length} games without workers…`);
    for (const sd of missing) done.push(playGame(sd, { ...opts, bots: seatBots(opts.bots, sd, opts.rotate) }));
  }
  return done;
}
