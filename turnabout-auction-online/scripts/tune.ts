// Tunes the smart bots' habits by playing them against each other.
//
//   npm run tune                         8 rounds, 6 challengers per round, 60 games each (about 3,000 games)
//   npm run tune -- --rounds 4 --challengers 4 --games 40     a shorter run
//   npm run tune -- --workers 4 --seed 9 --step 0.3
//
// Each round it makes a few challengers: the current champion's habits with two or three of them changed a little
// (how much a bot keeps for later, how greedy, how eager, how spiteful, how cheeky its first offer, how fast it gives
// ground, how patient). Each challenger plays games as one bot against three champions, from every seat in turn. The
// best one has to win clearly more than its fair share (25% at 4 players), then do it again in fresh games, before it
// becomes the champion. The champion is saved in data/bot-personality.json after every improvement, and every
// simulation uses it from then on (delete the file to go back to the built-in habits).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import type { Card } from "../src/cards/types.js";
import type { GameRecord, SimOptions } from "../src/sim/game.js";
import { DEFAULT_PERSONALITY, type Personality } from "../src/sim/planner.js";
import { runGames } from "../src/sim/pool.js";
import { makeRng } from "../src/sim/rng.js";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith("--")) args.set(a.slice(2), process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[++i] : "true");
}
const num = (k: string, d: number) => (args.has(k) ? Number(args.get(k)) : d);
const rounds = num("rounds", 8), challengers = num("challengers", 6), games = num("games", 60);
const workers = num("workers", Math.max(1, availableParallelism() - 1));
const seed = num("seed", Date.now() % 100000), step = num("step", 0.25);

const data = JSON.parse(readFileSync(new URL("../data/cards.json", import.meta.url), "utf8")) as { version: string | null; cards: Card[] };
const file = new URL("../data/bot-personality.json", import.meta.url);
type Habits = Pick<Personality, "keepFactor" | "greed" | "eagerness" | "spite" | "anchor" | "concede" | "patience">;
const KEYS: (keyof Habits)[] = ["keepFactor", "greed", "eagerness", "spite", "anchor", "concede", "patience"];
const RANGE: Record<keyof Habits, [number, number]> = {
  keepFactor: [0.2, 1], greed: [0, 120], eagerness: [0.15, 1], spite: [0, 1.2], anchor: [0.05, 0.9], concede: [0.1, 0.9], patience: [2, 12],
};
const saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
let champion: Habits = { ...pick(DEFAULT_PERSONALITY), ...(saved?.personality ?? {}) };
const history: unknown[] = saved?.history ?? [];
const rng = makeRng(seed);

function pick(p: Personality): Habits { return Object.fromEntries(KEYS.map((k) => [k, p[k]])) as Habits; }
function mutate(h: Habits): Habits {
  const out = { ...h };
  const n = 2 + Math.floor(rng() * 2);
  const keys = [...KEYS].sort(() => rng() - 0.5).slice(0, n);
  for (const k of keys) {
    const gauss = Math.sqrt(-2 * Math.log(rng() + 1e-12)) * Math.cos(2 * Math.PI * rng());
    let v = (out[k] || 0.01) * Math.exp(step * gauss);
    if (k === "greed" && out[k] < 3) v = out[k] + 10 * gauss; // greed can sit near 0
    const [lo, hi] = RANGE[k];
    v = Math.min(hi, Math.max(lo, v));
    out[k] = k === "patience" ? Math.round(v) : Math.round(v * 1000) / 1000;
  }
  return out;
}
const fmt = (h: Habits) => KEYS.map((k) => `${k} ${h[k]}`).join(", ");
const changes = (h: Habits) => KEYS.filter((k) => h[k] !== champion[k]).map((k) => `${k} ${champion[k]} → ${h[k]}`).join(", ");

/** Win share of the challenger (one seat, turning) against three champions. */
async function trial(ch: Habits, seeds: number[]): Promise<number> {
  const opts: SimOptions = {
    cards: data.cards, version: data.version, bots: ["smart", "smart", "smart", "smart"], rotate: true,
    centres: [ch, champion, champion, champion], tags: ["challenger", "champion", "champion", "champion"],
  };
  const rs: GameRecord[] = await runGames(opts, seeds, workers);
  let wins = 0;
  for (const g of rs) { const c = g.tags!.indexOf("challenger"); if (g.winners.includes(c)) wins += 1 / g.winners.length; }
  return wins / rs.length;
}

const t0 = Date.now();
console.log(`Tuning: ${rounds} rounds × ${challengers} challengers × ${games} games (+ re-checks), ${workers} worker${workers > 1 ? "s" : ""}, seed ${seed}.`);
console.log(`Champion: ${fmt(champion)}`);
const fair = 0.25, se = (n: number) => Math.sqrt((fair * (1 - fair)) / n);
let nextSeed = seed * 1000;
const seedsFor = (n: number) => Array.from({ length: n }, () => nextSeed++);
for (let round = 1; round <= rounds; round++) {
  const tried: { h: Habits; rate: number }[] = [];
  for (let i = 0; i < challengers; i++) {
    const h = mutate(champion);
    const rate = await trial(h, seedsFor(games));
    tried.push({ h, rate });
    console.log(`  round ${round}, challenger ${i + 1}: ${(rate * 100).toFixed(1)}% wins (${changes(h)})`);
  }
  tried.sort((a, b) => b.rate - a.rate);
  const best = tried[0];
  let verdict = "kept the champion";
  if (best.rate > fair + se(games)) {
    // a lucky streak is likely among several challengers: check again in fresh games
    const again = await trial(best.h, seedsFor(games));
    const both = (best.rate + again) / 2;
    if (again > fair && both > fair + se(2 * games)) {
      verdict = `new champion (${(both * 100).toFixed(1)}% over ${2 * games} games: ${changes(best.h)})`;
      history.push({ round, date: new Date().toISOString(), rate: Math.round(both * 1000) / 1000, games: 2 * games, from: champion, to: best.h });
      champion = best.h;
      writeFileSync(file, JSON.stringify({
        note: "Smart bots' habits, found by npm run tune. Each bot varies around these. Delete this file to go back to the built-in habits.",
        personality: champion, history,
      }, null, 2));
    } else verdict = `best challenger didn't hold up in fresh games (${(again * 100).toFixed(1)}%), kept the champion`;
  }
  console.log(`Round ${round}: ${verdict}. ${Math.round((Date.now() - t0) / 1000)} s so far.`);
}
console.log(`\nChampion: ${fmt(champion)}`);
console.log(existsSync(file) ? `Saved in data/bot-personality.json: simulations use it from now on.` : `No challenger beat the built-in habits: nothing saved.`);
