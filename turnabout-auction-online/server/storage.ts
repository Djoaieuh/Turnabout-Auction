// Where the server keeps its saved games.
//
// Without DATABASE_URL: files, as before. games/<ID>.json for every game, games/finished/ for finished ones.
// With DATABASE_URL (a Postgres connection string, e.g. a free Neon database): two tables instead, so the games
// survive a host that wipes its disk when it restarts (Render's free plan does).
//
// The server keeps every game in memory; this is only the backup it reloads when it starts.
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import type { GameState } from "../src/game/types.js";
import type { GameExport } from "../src/game/export.js";

export interface Storage {
  /** Where the games are, for the startup message. */
  where: string;
  loadAll(): Promise<GameState[]>;
  /** Saves a game after a move. Never throws: a failed save is logged and retried with the next move. */
  save(g: GameState): void;
  /** Keeps a finished game for analysis (npm run export-games). `name` is unique per finished game. */
  archive(name: string, x: GameExport): Promise<void>;
  /** Every finished game kept so far. */
  finished(): Promise<GameExport[]>;
  close(): Promise<void>;
}

export function openStorage(gamesDir: string): Storage {
  return process.env.DATABASE_URL ? database(process.env.DATABASE_URL) : files(gamesDir);
}

function files(dir: string): Storage {
  const finishedDir = join(dir, "finished");
  mkdirSync(dir, { recursive: true });
  return {
    where: dir,
    async loadAll() {
      const out: GameState[] = [];
      for (const f of readdirSync(dir)) {
        if (!f.endsWith(".json")) continue;
        try { out.push(JSON.parse(readFileSync(join(dir, f), "utf8")) as GameState); } catch (e) { console.error(`Could not load ${f}:`, e); }
      }
      return out;
    },
    save(g) {
      try {
        const file = join(dir, `${g.id}.json`);
        writeFileSync(`${file}.tmp`, JSON.stringify(g));
        renameSync(`${file}.tmp`, file);
      } catch (e) { console.error(`Could not save game ${g.id}:`, e); }
    },
    async archive(name, x) {
      mkdirSync(finishedDir, { recursive: true });
      writeFileSync(join(finishedDir, `${name}.json`), JSON.stringify(x, null, 1));
    },
    async finished() {
      let names: string[] = [];
      try { names = readdirSync(finishedDir).filter((f) => f.endsWith(".json")).sort(); } catch { /* no folder yet */ }
      const out: GameExport[] = [];
      for (const f of names) {
        try { out.push(JSON.parse(readFileSync(join(finishedDir, f), "utf8")) as GameExport); } catch (e) { console.warn(`Skipped ${f}: ${(e as Error).message}`); }
      }
      return out;
    },
    async close() {},
  };
}

function database(url: string): Storage {
  const pool = new pg.Pool({ connectionString: url, max: 3 });
  pool.on("error", (e) => console.error("Database connection error:", e.message));
  const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, state JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS finished_games (name TEXT PRIMARY KEY, game JSONB NOT NULL, finished_at TIMESTAMPTZ NOT NULL DEFAULT now());
  `);
  // One write at a time per game, and only the latest state: a move made while a save is on its way is saved right after.
  const writing = new Set<string>();
  const waiting = new Map<string, string>();
  const write = async (id: string, json: string) => {
    writing.add(id);
    try {
      await ready;
      await pool.query(`INSERT INTO games (id, state, updated_at) VALUES ($1, $2, now())
        ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = now()`, [id, json]);
    } catch (e) {
      console.error(`Could not save game ${id}:`, (e as Error).message);
    } finally {
      writing.delete(id);
      const next = waiting.get(id);
      if (next !== undefined) { waiting.delete(id); void write(id, next); }
    }
  };
  return {
    where: "the database (DATABASE_URL)",
    async loadAll() {
      await ready;
      const { rows } = await pool.query<{ state: GameState }>("SELECT state FROM games");
      return rows.map((r) => r.state);
    },
    save(g) {
      const json = JSON.stringify(g);
      if (writing.has(g.id)) waiting.set(g.id, json);
      else void write(g.id, json);
    },
    async archive(name, x) {
      await ready;
      await pool.query("INSERT INTO finished_games (name, game) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING", [name, JSON.stringify(x)]);
    },
    async finished() {
      await ready;
      const { rows } = await pool.query<{ game: GameExport }>("SELECT game FROM finished_games ORDER BY name");
      return rows.map((r) => r.game);
    },
    async close() {
      while (writing.size) await new Promise((r) => setTimeout(r, 50));
      await pool.end();
    },
  };
}
