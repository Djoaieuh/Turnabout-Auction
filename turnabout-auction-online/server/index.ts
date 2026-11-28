// Turnabout Auction game server: one Node process, HTTP for creating/joining games,
// WebSocket for playing. The server holds every game's full state; each player only
// ever receives their own view (see view() in src/game/rules.ts).
//
//   npm start                 serves the built client from dist/ and the game on one port
//   PORT=8080 GAMES_DIR=./games ALLOWED_ORIGINS=https://you.github.io npm start
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import cardData from "../data/cards.json" with { type: "json" };
import type { Card } from "../src/cards/types.js";
import { act, createGame, join as joinGame, makeRules, RuleError, seatForToken, view } from "../src/game/rules.js";
import type { Action, GameState } from "../src/game/types.js";

const root = resolve(import.meta.dirname, "..");
const PORT = Number(process.env.PORT ?? 8080);
const GAMES_DIR = resolve(process.env.GAMES_DIR ?? join(root, "games"));
const DIST = join(root, "dist");
const ALLOWED = (process.env.ALLOWED_ORIGINS ?? "*").split(",").map((s) => s.trim());

const rules = makeRules(cardData.cards as unknown as Card[], cardData.version as string | null);
const games = new Map<string, GameState>();
const sockets = new Map<string, Set<{ ws: WebSocket; seat: string }>>();

// ---------------- saving ----------------

mkdirSync(GAMES_DIR, { recursive: true });
for (const f of readdirSync(GAMES_DIR)) {
  if (!f.endsWith(".json")) continue;
  try {
    const g = JSON.parse(readFileSync(join(GAMES_DIR, f), "utf8")) as GameState;
    games.set(g.id, g);
  } catch (e) {
    console.error(`Could not load ${f}:`, e);
  }
}
console.log(`Loaded ${games.size} saved game(s) from ${GAMES_DIR}`);

function save(g: GameState) {
  const file = join(GAMES_DIR, `${g.id}.json`);
  writeFileSync(`${file}.tmp`, JSON.stringify(g));
  renameSync(`${file}.tmp`, file);
}

// ---------------- HTTP ----------------

function cors(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin;
  if (origin && (ALLOWED.includes("*") || ALLOWED.includes(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new RuleError("Request too large.");
  }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new RuleError("Bad request."); }
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const newId = () => [...randomBytes(6)].map((b) => ALPHABET[b % ALPHABET.length]).join("");

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

function serveStatic(req: IncomingMessage, res: ServerResponse) {
  if (!existsSync(DIST)) return send(res, 404, { error: "Client not built. Run npm run build, or use npm run dev." });
  const path = decodeURIComponent((req.url ?? "/").split("?")[0]);
  let file = normalize(join(DIST, path));
  if (!file.startsWith(DIST)) return send(res, 403, { error: "Forbidden" });
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) file = join(DIST, "index.html");
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  res.end(readFileSync(file));
}

const server = createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  const url = (req.url ?? "/").split("?")[0];
  try {
    if (req.method === "GET" && url === "/api/health") return send(res, 200, { ok: true, version: rules.version, games: games.size });
    if (req.method === "POST" && url === "/api/games") {
      const body = await readJson(req);
      let id = newId();
      while (games.has(id)) id = newId();
      const token = randomUUID();
      const g = createGame(rules, id, String(body.name ?? ""), token);
      games.set(id, g);
      save(g);
      return send(res, 200, { id, seat: g.host, token });
    }
    const m = url.match(/^\/api\/games\/([A-Za-z0-9]+)(\/join)?$/);
    if (m) {
      const g = games.get(m[1].toUpperCase());
      if (!g) return send(res, 404, { error: "No game with that code." });
      if (req.method === "GET" && !m[2]) return send(res, 200, { id: g.id, phase: g.phase, players: g.seats.map((s) => s.name), version: g.version });
      if (req.method === "POST" && m[2]) {
        const body = await readJson(req);
        const r = joinGame(g, String(body.name ?? ""), randomUUID());
        save(g);
        broadcast(g);
        return send(res, 200, { id: g.id, seat: r.seat, token: r.token, rejoined: r.rejoined });
      }
    }
    if (url.startsWith("/api/")) return send(res, 404, { error: "Not found" });
    return serveStatic(req, res);
  } catch (e) {
    if (e instanceof RuleError) return send(res, 400, { error: e.message });
    console.error(e);
    return send(res, 500, { error: "Server error" });
  }
});

// ---------------- WebSocket ----------------

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 200_000 });

function connectedSeats(id: string) {
  return [...new Set([...(sockets.get(id) ?? [])].map((s) => s.seat))];
}

function broadcast(g: GameState) {
  const conns = sockets.get(g.id);
  if (!conns) return;
  const online = connectedSeats(g.id);
  for (const c of conns) {
    if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify({ t: "state", view: view(rules, g, c.seat, online) }));
  }
}

wss.on("connection", (ws, req) => {
  const origin = req.headers.origin;
  if (origin && !ALLOWED.includes("*") && !ALLOWED.includes(origin)) return ws.close(1008, "Origin not allowed");
  let me: { game: GameState; seat: string; entry: { ws: WebSocket; seat: string } } | null = null;
  const error = (message: string) => ws.send(JSON.stringify({ t: "error", message }));

  ws.on("message", (raw) => {
    let msg: { t?: string; game?: string; token?: string; action?: Action };
    try { msg = JSON.parse(String(raw)); } catch { return error("Bad message."); }

    if (msg.t === "hello") {
      const g = games.get(String(msg.game ?? "").toUpperCase());
      if (!g) return error("No game with that code.");
      const seat = seatForToken(g, String(msg.token ?? ""));
      if (!seat) return ws.send(JSON.stringify({ t: "unknownSeat" }));
      const entry = { ws, seat };
      if (!sockets.has(g.id)) sockets.set(g.id, new Set());
      sockets.get(g.id)!.add(entry);
      me = { game: g, seat, entry };
      broadcast(g);
      return;
    }

    if (msg.t === "act") {
      if (!me) return error("Join the game first.");
      try {
        act(rules, me.game, me.seat, msg.action as Action);
        save(me.game);
        broadcast(me.game);
      } catch (e) {
        if (e instanceof RuleError) return error(e.message);
        console.error(e);
        return error("Something went wrong on the server.");
      }
    }
  });

  ws.on("close", () => {
    if (!me) return;
    sockets.get(me.game.id)?.delete(me.entry);
    broadcast(me.game);
  });
});

// Keep connections alive through proxies that close idle sockets
setInterval(() => { for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.ping(); }, 25_000);

server.listen(PORT, () => console.log(`Turnabout Auction server on http://localhost:${PORT} (cards ${rules.version ?? "?"})`));
