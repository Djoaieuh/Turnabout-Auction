// A finished game, exported for analysis: one complete JSON record, and the same data as
// spreadsheet tables (CSV), one row per thing worth counting. The tables can be stacked across
// games: every row starts with the game's id.
//
// Used by the server (the download at the end of a game, and the archive of finished games)
// and by `npm run export-games` (all finished games in one set of tables).
import type { Card } from "../cards/types.js";
import type { GameEvent, GameState } from "./types.js";

export const EXPORT_FORMAT = "turnabout-auction/game-export@1";

export interface GameExport {
  format: string;
  exportedAt: string;
  id: string;
  cardsVersion: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  eras: string[];
  lastTurn: number;
  spectators?: string[];
  players: { seat: string; name: string; finalGold: number; rank: number; winner: boolean; trades: number; bestSale: number; bestSaleTurn: number }[];
  /** Gold of every player after each turn's sales. */
  turns: GameState["turns"];
  /** Everything that happened, structured (see GameEvent in types.ts). */
  events: GameEvent[];
  /** The log as the players saw it, in English and French. */
  log: GameState["log"];
}

export function gameExport(g: GameState): GameExport {
  const seats = g.seats.filter((s) => !s.spectator).map((s) => g.players[s.seat]).filter(Boolean);
  const ranked = [...seats].sort((a, b) => b.gold - a.gold);
  return {
    format: EXPORT_FORMAT,
    exportedAt: new Date().toISOString(),
    id: g.id,
    cardsVersion: g.version,
    createdAt: g.createdAt,
    startedAt: g.events.find((e) => e.type === "game_start")?.at ?? null,
    finishedAt: g.phase === "finished" ? g.events.find((e) => e.type === "game_end")?.at ?? g.log.at(-1)?.at ?? null : null,
    eras: g.eras,
    lastTurn: g.lastTurn,
    spectators: g.seats.filter((s) => s.spectator).map((s) => s.name),
    players: seats.map((p) => ({
      seat: p.seat, name: p.name, finalGold: p.gold, rank: ranked.findIndex((q) => q.gold === p.gold) + 1,
      winner: g.winners.includes(p.seat), trades: p.stats.trades, bestSale: p.stats.bestSale, bestSaleTurn: p.stats.bestSaleTurn,
    })),
    turns: g.turns,
    events: g.events,
    log: g.log,
  };
}

// ---------------- tables ----------------

type Row = Record<string, string | number | boolean | null | undefined>;

/** RFC 4180 CSV with a header row; starts with a BOM so Excel reads the accents. */
function csv(rows: Row[], columns: string[]): string {
  const cell = (v: Row[string]) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [columns.join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}

const list = (xs: unknown) => (Array.isArray(xs) ? xs.join(" | ") : "");

/** The tables for one or more games, by file name. */
export function exportTables(games: GameExport[], catalog: Map<string, Card>): Record<string, string> {
  const nameOf = (id: unknown) => (typeof id === "string" ? catalog.get(id)?.name ?? id : "");
  const setOf = (id: unknown) => (typeof id === "string" ? catalog.get(id)?.set ?? "" : "");
  const t: Record<string, Row[]> = { games: [], players: [], turns: [], draws: [], sales: [], trades: [], offers: [], abilities: [], manual: [], events: [], log: [] };

  for (const x of games) {
    const game = x.id;
    const who = (seat: unknown) => x.players.find((p) => p.seat === seat)?.name ?? (seat as string) ?? "";
    const ev = (type: GameEvent["type"]) => x.events.filter((e) => e.type === type);
    t.games.push({
      game, cards_version: x.cardsVersion, created_at: x.createdAt, started_at: x.startedAt, finished_at: x.finishedAt,
      players: x.players.length, eras: x.eras.join(" | "), turns: x.turns.length, last_turn: x.lastTurn,
      winners: x.players.filter((p) => p.winner).map((p) => p.name).join(" | "), trades: ev("trade").length, offers: ev("offer").length,
    });
    for (const p of x.players) t.players.push({ game, seat: p.seat, name: p.name, final_gold: p.finalGold, rank: p.rank, winner: p.winner, trades: p.trades, best_sale: p.bestSale, best_sale_turn: p.bestSaleTurn });

    // turns: gold before and after, what the sale earned
    for (const e of ev("sale")) {
      const d = e.data as { units: unknown[]; saleTotal: number; cappedFrom?: number; gold: { amount: number }[]; total: number; goldBefore: number; goldAfter: number; destroyed: unknown[]; kept: string[] };
      t.turns.push({
        game, turn: e.turn, seat: e.seat, name: who(e.seat), gold_before: d.goldBefore, cards_sold: d.units.length, sale_total: d.saleTotal,
        capped_from: d.cappedFrom, gold_from_effects: d.gold.reduce((s, g) => s + g.amount, 0), earned: d.total, gold_after: d.goldAfter,
        destroyed: d.destroyed.length, cards_kept: d.kept.length,
      });
      for (const u of d.units as { card: string | null; printed?: string; name: string; base: number; mods: { kind: string; value: number; source: string }[]; fixed: boolean; value: number }[]) {
        t.sales.push({
          game, turn: e.turn, seat: e.seat, name: who(e.seat), card: u.card, card_name: nameOf(u.card), set: setOf(u.card), copied_by: u.printed ?? "",
          base: u.base, value: u.value, gain: u.value - u.base, fixed: u.fixed,
          flat_bonus: u.mods.filter((m) => m.kind === "flat").reduce((s, m) => s + m.value, 0),
          multiplier: u.mods.filter((m) => m.kind === "mult").reduce((s, m) => s * m.value, 1),
          modifiers: u.mods.map((m) => `${m.kind === "flat" ? (m.value >= 0 ? "+" : "") + m.value : "×" + m.value} ${m.source}`).join(" | "),
        });
      }
    }

    // draws: every card drawn at the start of a turn, and where it was placed
    for (const s of ev("turn_start")) {
      const players = s.data.players as Record<string, { drew: string[] }>;
      for (const [seat, d] of Object.entries(players)) {
        const placed = x.events.find((e) => e.type === "placed" && e.turn === s.turn && e.seat === seat)?.data as { reserve: string[]; display: string[] } | undefined;
        const left = { reserve: [...(placed?.reserve ?? [])], display: [...(placed?.display ?? [])] };
        for (const card of d.drew) {
          const where = left.reserve.includes(card) ? "reserve" : left.display.includes(card) ? "display" : "destroyed";
          if (where !== "destroyed") left[where].splice(left[where].indexOf(card), 1);
          t.draws.push({ game, turn: s.turn, seat, name: who(seat), card, card_name: nameOf(card), set: setOf(card), placed: where });
        }
      }
    }

    for (const e of ev("trade")) {
      const d = e.data as { offer: string; a: string; b: string; first: boolean; commission: number; aGave: { faceUp: string[]; faceDown: string[]; gold: number }; bGave: { faceUp: string[]; faceDown: string[]; gold: number } };
      t.trades.push({
        game, turn: e.turn, at: e.at, offer: d.offer, player_a: who(d.a), player_b: who(d.b),
        a_gave_face_up: list(d.aGave.faceUp), a_gave_face_down: list(d.aGave.faceDown), a_gave_gold: d.aGave.gold,
        b_gave_face_up: list(d.bGave.faceUp), b_gave_face_down: list(d.bGave.faceDown), b_gave_gold: d.bGave.gold,
        first_trade: d.first, commission_each: d.commission,
      });
    }

    for (const e of ev("offer")) {
      const d = e.data as { offer: string; to: string; counterOf?: string; note: string; give: { faceUp: string[]; faceDown: string[]; gold: number }; ask: { faceUp: string[]; gold: number } };
      const closed = x.events.find((c) => c.type === "offer_closed" && (c.data as { offer: string }).offer === d.offer);
      t.offers.push({
        game, turn: e.turn, at: e.at, offer: d.offer, from: who(e.seat), to: who(d.to), counter_of: d.counterOf ?? "",
        give_face_up: list(d.give.faceUp), give_face_down: list(d.give.faceDown), give_gold: d.give.gold,
        ask_face_up: list(d.ask.faceUp), ask_gold: d.ask.gold,
        outcome: (closed?.data as { status?: string } | undefined)?.status ?? "open", closed_at: closed?.at ?? "",
        seconds_open: closed ? Math.round((Date.parse(closed.at) - Date.parse(e.at)) / 1000) : "", note: d.note,
      });
    }

    for (const e of [...ev("ability"), ...ev("answered"), ...ev("revealed"), ...ev("displayed_and_destroyed")]) {
      const { card, ...rest } = e.data as { card?: string };
      t.abilities.push({ game, turn: e.turn, at: e.at, type: e.type, seat: e.seat, name: who(e.seat), card: card ?? "", card_name: nameOf(card), details: JSON.stringify(rest) });
    }
    for (const e of ev("manual")) {
      const d = e.data as { tool: string; reason: string };
      t.manual.push({ game, turn: e.turn, at: e.at, seat: e.seat, name: who(e.seat), tool: d.tool, reason: d.reason, details: JSON.stringify(e.data) });
    }
    for (const e of x.events) t.events.push({ game, n: e.n, at: e.at, turn: e.turn, phase: e.phase, type: e.type, seat: e.seat ?? "", name: e.seat ? who(e.seat) : "", data: JSON.stringify(e.data) });
    for (const l of x.log) t.log.push({ game, n: l.n, at: l.at, turn: l.turn, phase: l.phase, kind: l.kind, seat: l.seat ?? "", text_en: l.text, text_fr: l.fr ?? "" });
  }

  // fixed columns, so a table has its headings even when nothing happened
  const header: Record<string, string[]> = {
    games: ["game", "cards_version", "created_at", "started_at", "finished_at", "players", "eras", "turns", "last_turn", "winners", "trades", "offers"],
    players: ["game", "seat", "name", "final_gold", "rank", "winner", "trades", "best_sale", "best_sale_turn"],
    turns: ["game", "turn", "seat", "name", "gold_before", "cards_sold", "sale_total", "capped_from", "gold_from_effects", "earned", "gold_after", "destroyed", "cards_kept"],
    draws: ["game", "turn", "seat", "name", "card", "card_name", "set", "placed"],
    sales: ["game", "turn", "seat", "name", "card", "card_name", "set", "copied_by", "base", "value", "gain", "fixed", "flat_bonus", "multiplier", "modifiers"],
    trades: ["game", "turn", "at", "offer", "player_a", "player_b", "a_gave_face_up", "a_gave_face_down", "a_gave_gold", "b_gave_face_up", "b_gave_face_down", "b_gave_gold", "first_trade", "commission_each"],
    offers: ["game", "turn", "at", "offer", "from", "to", "counter_of", "give_face_up", "give_face_down", "give_gold", "ask_face_up", "ask_gold", "outcome", "closed_at", "seconds_open", "note"],
    abilities: ["game", "turn", "at", "type", "seat", "name", "card", "card_name", "details"],
    manual: ["game", "turn", "at", "seat", "name", "tool", "reason", "details"],
    events: ["game", "n", "at", "turn", "phase", "type", "seat", "name", "data"],
    log: ["game", "n", "at", "turn", "phase", "kind", "seat", "text_en", "text_fr"],
  };
  return Object.fromEntries(Object.keys(t).map((name) => [`${name}.csv`, csv(t[name], header[name])]));
}

/** A short guide to the files, put in every download. */
export const README = `Turnabout Auction: game data
============================

game.json     Everything about the game: players, final standings, gold after each turn,
              every event (with card ids and hidden information such as face-down cards),
              and the log in English and French.

The CSV files hold the same data as tables, one row per thing. Every row starts with the game
id, so tables from several games can be stacked (npm run export-games does that for every
finished game on the server).

games.csv      one row per game
players.csv    one row per player: final gold, rank, winner, trades, best sale
turns.csv      one row per player per turn: gold before, sale total, gold from card effects, earned, gold after
sales.csv      one row per artefact sold: base value, final value, bonuses, multipliers and where they came from
draws.csv      one row per card drawn at the start of a turn, and whether it went to the reserve or the display
trades.csv     one row per completed trade, including face-down cards
offers.csv     one row per offer: what was offered and asked, and whether it was accepted, declined, countered, withdrawn or cancelled
abilities.csv  card abilities used, prompts answered, cards revealed
manual.csv     manual tool uses, with the reason given
events.csv     every event, with its details as JSON
log.csv        the game log, in English and French

Cards are given by their id (e.g. victors_crown); card_name columns give the English name.
`;
