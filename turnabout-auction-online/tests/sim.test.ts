import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card } from "../src/cards/types.js";
import type { GameState } from "../src/game/types.js";
import { lineUp, playGame, seatBots } from "../src/sim/game.js";
import { boost, computeStats, wilson } from "../src/sim/stats.js";
import { findCards, focusHtml } from "../src/sim/focus.js";
import { nextTurnValue } from "../src/sim/evaluate.js";

const data = JSON.parse(readFileSync(new URL("../data/cards.json", import.meta.url), "utf8")) as { version: string; cards: Card[] };
const opts = (bots: ("smart" | "basic" | "random")[]) => ({ cards: data.cards, version: data.version, bots });

describe("simulation", () => {
  it("random bots play whole games without the rules refusing anything", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const g = playGame(seed, opts(["random", "random", "random", "random"]));
      expect(g.turnsPlayed).toBe(5);
      expect(g.errors).toEqual([]);
      expect(g.winners.length).toBeGreaterThan(0);
    }
  });
  it("smart bots play whole games, and the same seed plays the same game", () => {
    const a = playGame(7, opts(["smart", "smart", "smart", "smart"]));
    const b = playGame(7, opts(["smart", "smart", "smart", "smart"]));
    expect(a.errors).toEqual([]);
    expect(a.turnsPlayed).toBe(5);
    expect(a.gold).toEqual(b.gold);
    expect(a.sold.length).toBeGreaterThan(20);
    expect(a.trades).toBeGreaterThan(0);
  }, 20_000);
  it("smart bots beat random ones", () => {
    let smart = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const bots = (seed % 2 ? ["smart", "random", "smart", "random"] : ["random", "smart", "random", "smart"]) as ("smart" | "random")[];
      const g = playGame(seed, opts(bots));
      smart += g.winners.filter((w) => bots[w] === "smart").length / g.winners.length;
    }
    expect(smart).toBeGreaterThanOrEqual(5);
  }, 30_000);
  it("smart bots haggle: they open, counter, trade and record prices", () => {
    let game: GameState | null = null;
    const g = playGame(5, { ...opts(["smart", "smart", "smart", "smart"]), onEnd: (x) => { game = x; } });
    expect(g.errors).toEqual([]);
    expect(g.talks.opened).toBeGreaterThan(5);
    expect(g.talks.counters).toBeGreaterThan(0);
    expect(g.talks.deals).toBe(g.trades);
    expect(g.prices.length).toBeGreaterThan(0);
    // a counter-offer always answers the other player's latest offer, between the same two players
    const offers = game!.offers;
    for (const o of offers) if (o.counterOf) {
      const old = offers.find((x) => x.id === o.counterOf)!;
      expect([old.from, old.to]).toEqual([o.to, o.from]);
    }
  }, 30_000);
  it("records every sale and negotiation in full, and builds a focus page for an artefact", () => {
    const games = [playGame(21, opts(["smart", "smart", "smart", "smart"])), playGame(22, opts(["smart", "smart", "smart", "smart"]))];
    for (const g of games) {
      expect(g.saleLog.length).toBeGreaterThan(5);
      expect(g.negotiations.length).toBe(g.talks.opened);
      expect(g.negotiations.filter((n) => n.outcome === "accepted").length).toBe(g.trades);
      expect(g.drawLog.length).toBeGreaterThan(20);
      expect(g.endHands).toHaveLength(4);
      for (const s of g.saleLog) expect(s.cards.length).toBeGreaterThan(0);
    }
    const { found, missing } = findCards("golden lotus, Spear of Mercy, nope", data.cards);
    expect(found.map((c) => c.id)).toEqual(["golden_lotus", "spear_of_mercy"]);
    expect(missing).toEqual(["nope"]);
    const sold = games.flatMap((g) => g.saleLog.flatMap((s) => s.cards)).find((c) => !c.destroyed)!;
    const card = data.cards.find((c) => c.id === sold.card)!;
    const html = focusHtml(card, games, data.cards, computeStats(games, data.cards).cards.find((c) => c.id === card.id), { date: "today", version: data.version });
    expect(html).toContain(card.name);
    expect(html).toContain("The 20 highest");
    expect(html).toContain(sold.lines[0].replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
  }, 30_000);
  it("bots price next turn's draws: a sold Sarcophagus costs the whole draw, a Wine Cup gives one more", () => {
    const res = (draw: object[]) => ({ players: [{ id: "p1", units: [], saleTotal: 0, gold: [], total: 0, destroyed: [], prompts: [], manual: [], nextTurn: [{ source: "x", effect: "", draw }] }] }) as never;
    expect(nextTurnValue(res([{ player: "p1", none: true }]), "p1", 3, 50, false)).toBe(-300); // 6 cards not drawn
    expect(nextTurnValue(res([{ player: "p1", extra: 1 }]), "p1", 3, 50, false)).toBe(50);
    expect(nextTurnValue(res([{ player: "p2", none: true }]), "p1", 3, 50, false)).toBe(0); // someone else's
    expect(nextTurnValue(res([{ player: "p1", none: true }]), "p1", 3, 50, true)).toBe(0); // no next turn
  });
  it("a line-up turns one seat per game", () => {
    expect(seatBots(["smart", "basic", "basic", "basic"], 0, true)).toEqual(["smart", "basic", "basic", "basic"]);
    expect(seatBots(["smart", "basic", "basic", "basic"], 1, true)).toEqual(["basic", "basic", "basic", "smart"]);
    expect(seatBots(["smart", "basic"], 7)).toEqual(["smart", "basic"]);
    // habits and labels turn with the bots (the tuner's challenger keeps its habits whatever its seat)
    const o = lineUp({ ...opts(["smart", "smart", "smart", "smart"]), rotate: true, centres: [{ greed: 99 }, null, null, null], tags: ["c", "x", "x", "x"] }, 1);
    expect(o.tags).toEqual(["x", "x", "x", "c"]);
    expect(o.centres![3]).toEqual({ greed: 99 });
  });
  it("a sold artefact records its value and what it added", () => {
    const g = playGame(3, opts(["smart", "smart", "smart", "smart"]));
    for (const s of g.sold) {
      expect(data.cards.some((c) => c.id === s.card)).toBe(true);
      expect(Number.isFinite(s.own) && Number.isFinite(s.others) && Number.isFinite(s.value)).toBe(true);
    }
    const stats = computeStats([g], data.cards);
    expect(stats.cards.length).toBe(data.cards.length);
    expect(stats.sets.length).toBeGreaterThan(10);
    expect(stats.eras.map((e) => e.name).sort()).toContain("Egyptian");
  }, 20_000);
  it("records what each seat drew, what it used, and how pairs of sold artefacts did together", () => {
    const g = playGame(11, opts(["smart", "smart", "smart", "smart"]));
    expect(g.drewBy).toHaveLength(4);
    expect(g.drewBy.every((xs) => xs.length >= 9)).toBe(true);
    expect(g.pairs.length).toBeGreaterThan(10);
    for (const p of g.pairs) { expect(p.a <= p.b).toBe(true); expect([p.aLoss, p.bLoss, p.bothLoss].every(Number.isFinite)).toBe(true); }
    const stats = computeStats([g], data.cards);
    expect(stats.cardPairs.length + stats.setPairs.length).toBeGreaterThan(0);
  }, 20_000);
  it("a win boost is the win rate with minus the win rate without, with a range", () => {
    const b = boost(40, 100, 60, 300); // 40% against 20%
    expect(b.delta).toBeCloseTo(0.2);
    expect(b.low).toBeLessThan(0.2);
    expect(b.high).toBeGreaterThan(0.2);
  });
  it("win rates come with a 95% range", () => {
    const w = wilson(30, 100);
    expect(w.rate).toBe(0.3);
    expect(w.low).toBeCloseTo(0.219, 2);
    expect(w.high).toBeCloseTo(0.396, 2);
  });
});
