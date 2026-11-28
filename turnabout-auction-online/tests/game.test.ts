import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Card } from "../src/cards/types.js";
import { act, createGame, join, makeRules, RuleError, view, type Rules } from "../src/game/rules.js";
import type { GameState } from "../src/game/types.js";

const data = JSON.parse(readFileSync(resolve(import.meta.dirname, "../data/cards.json"), "utf8"));
const cards: Card[] = data.cards;

function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function threePlayers(): { r: Rules; g: GameState } {
  const r = makeRules(cards, data.version, seeded(7));
  const g = createGame(r, "G1", "Djo", "t1");
  join(g, "Ry", "t2");
  join(g, "Clo", "t3");
  act(r, g, "p1", { type: "setEras", eras: ["Egyptian", "Pirate", "Ancient Greece", "Feudal Japan"] });
  act(r, g, "p1", { type: "start" });
  return { r, g };
}
const seats = ["p1", "p2", "p3"];
const placeAll = (r: Rules, g: GameState) => { for (const s of seats) act(r, g, s, { type: "place", reserve: [] }); };
const doneAll = (r: Rules, g: GameState) => { for (const s of seats) act(r, g, s, { type: "doneTrading", done: true }); };

describe("lobby and setup", () => {
  it("needs players + 1 Eras and at least 3 players", () => {
    const r = makeRules(cards, "0.1", seeded());
    const g = createGame(r, "G", "Djo", "t1");
    join(g, "Ry", "t2");
    expect(() => act(r, g, "p1", { type: "start" })).toThrow(/at least 3/);
    join(g, "Clo", "t3");
    act(r, g, "p1", { type: "setEras", eras: ["Egyptian", "Pirate"] });
    expect(() => act(r, g, "p1", { type: "start" })).toThrow(/Choose 4 Eras/);
    expect(() => act(r, g, "p2", { type: "setEras", eras: [] })).toThrow(/Only the player/);
  });
  it("builds the deck from the chosen Eras plus every no-Era card", () => {
    const { g } = threePlayers();
    const total = g.deck.length + Object.values(g.players).reduce((s, p) => s + p.drawn.length, 0);
    expect(total).toBe(4 * 48 + 4);
    expect(Object.values(g.players).every((p) => p.gold === 200 && p.drawn.length === 9)).toBe(true);
  });
  it("rejoining with the same name gives the same seat; strangers can't join a started game", () => {
    const { g } = threePlayers();
    expect(join(g, "ry", "other")).toMatchObject({ seat: "p2", token: "t2", rejoined: true });
    expect(() => join(g, "Zed", "t9")).toThrow(/already started/);
  });
});

describe("draw and placement", () => {
  it("puts up to 4 in reserve, the rest on display, all revealed once everyone is ready", () => {
    const { r, g } = threePlayers();
    const p = g.players.p1;
    expect(() => act(r, g, "p1", { type: "place", reserve: p.drawn.slice(0, 5).map((c) => c.uid) })).toThrow(/holds 4/);
    act(r, g, "p1", { type: "place", reserve: p.drawn.slice(0, 4).map((c) => c.uid) });
    expect([p.reserve.length, p.display.length]).toEqual([0, 0]); // nothing on the table yet
    expect(view(r, g, "p2").players.find((x) => x.seat === "p1")!.display).toEqual([]);
    act(r, g, "p1", { type: "unplace" });
    act(r, g, "p1", { type: "place", reserve: p.drawn.slice(0, 4).map((c) => c.uid) });
    expect(g.phase).toBe("draw");
    act(r, g, "p2", { type: "place", reserve: [] });
    act(r, g, "p3", { type: "place", reserve: [] });
    expect(g.phase).toBe("trade");
    expect([p.reserve.length, p.display.length]).toEqual([4, 5]);
  });
});

describe("hidden information", () => {
  it("other players see only how many cards are in a reserve", () => {
    const { r, g } = threePlayers();
    act(r, g, "p1", { type: "place", reserve: g.players.p1.drawn.slice(0, 3).map((c) => c.uid) });
    act(r, g, "p2", { type: "place", reserve: [] });
    act(r, g, "p3", { type: "place", reserve: [] });
    const v = view(r, g, "p2");
    const p1 = v.players.find((p) => p.seat === "p1")!;
    expect(p1.reserveCount).toBe(3);
    expect(JSON.stringify(v)).not.toContain(g.players.p1.reserve[0].uid);
    expect(JSON.stringify(v)).not.toContain("t1"); // seat tokens never leave the server
    expect(v.mine.seat).toBe("p2");
    expect(v.deckCount).toBe(g.deck.length);
    expect("deck" in v).toBe(false);
  });
  it("a face-down card given to another player stays hidden in the log", () => {
    const { r, g } = threePlayers();
    placeAll(r, g);
    const c = g.players.p1.display[0];
    act(r, g, "p1", { type: "manual", tool: { kind: "giveCard", uid: c.uid, to: "p2", faceDown: true }, reason: "traded" });
    expect(g.players.p2.reserve.map((x) => x.uid)).toContain(c.uid);
    expect(g.log.at(-1)!.text).toMatch(/gave a face-down artefact to Ry/);
    expect(g.players.p2.history[c.uid]).toMatchObject({ byTrade: true, obtainedTurn: 1 });
  });
  it("sales stay hidden until everyone has locked in", () => {
    const { r, g } = threePlayers();
    placeAll(r, g);
    doneAll(r, g);
    expect(g.phase).toBe("sell");
    const c = g.players.p1.display[0];
    act(r, g, "p1", { type: "setSale", sale: [{ uid: c.uid, card: c.card }], facts: { firstTrade: false, tradedWith: [], trades: 0 } });
    act(r, g, "p1", { type: "lock", locked: true });
    expect(view(r, g, "p2").sales).toBeNull();
    expect(JSON.stringify(view(r, g, "p2").players)).not.toContain('"sale"');
  });
});

describe("trading phase", () => {
  it("revealing moves reserve to display and is remembered for this turn", () => {
    const { r, g } = threePlayers();
    act(r, g, "p1", { type: "place", reserve: [g.players.p1.drawn[0].uid] });
    act(r, g, "p2", { type: "place", reserve: [] });
    act(r, g, "p3", { type: "place", reserve: [] });
    const c = g.players.p1.reserve[0];
    act(r, g, "p1", { type: "reveal", uid: c.uid });
    expect(g.players.p1.display.at(-1)).toEqual(c);
    expect(g.players.p1.history[c.uid].revealedTurn).toBe(1);
    expect(() => act(r, g, "p1", { type: "reveal", uid: c.uid })).toThrow(RuleError);
  });
});

describe("selling", () => {
  it("only cards from your hand, and the Two-Set Rule is checked when locking in", () => {
    const { r, g } = threePlayers();
    placeAll(r, g);
    doneAll(r, g);
    const facts = { firstTrade: false, tradedWith: [], trades: 0 };
    expect(() => act(r, g, "p1", { type: "setSale", sale: [{ uid: g.players.p2.display[0].uid, card: g.players.p2.display[0].card }], facts })).toThrow(/your hand/);
    const hand = g.players.p1.display;
    const bySet = new Map<string, typeof hand>();
    for (const c of hand) {
      const set = cards.find((x) => x.id === c.card)!.set;
      bySet.set(set, [...(bySet.get(set) ?? []), c]);
    }
    if (bySet.size >= 3) {
      const three = [...bySet.values()].slice(0, 3).map((cs) => ({ uid: cs[0].uid, card: cs[0].card }));
      act(r, g, "p1", { type: "setSale", sale: three, facts });
      expect(() => act(r, g, "p1", { type: "lock", locked: true })).toThrow(/Two-Set Rule/);
    }
  });

  it("plays 5 full turns: gold is paid, sold cards are discarded, a winner is named", () => {
    const { r, g } = threePlayers();
    for (let turn = 1; turn <= 5; turn++) {
      expect(g.turn).toBe(turn);
      placeAll(r, g);
      doneAll(r, g);
      for (const s of seats) {
        const p = g.players[s];
        // sell everything from the biggest Set in hand (always a legal sale, ignoring Forgeries)
        const bySet = new Map<string, { uid: string; card: string }[]>();
        for (const c of [...p.reserve, ...p.display]) {
          if (c.card === "convincing_forgery") continue;
          const set = cards.find((x) => x.id === c.card)!.set;
          bySet.set(set, [...(bySet.get(set) ?? []), { uid: c.uid, card: c.card }]);
        }
        const best = [...bySet.values()].sort((a, b) => b.length - a.length)[0] ?? [];
        act(r, g, s, { type: "setSale", sale: best, facts: { firstTrade: false, tradedWith: [], trades: 0 } });
        act(r, g, s, { type: "lock", locked: true });
      }
      expect(g.phase).toBe("results");
      const before = Object.fromEntries(seats.map((s) => [s, g.players[s].gold]));
      const v = view(r, g, "p1");
      const totals = Object.fromEntries(v.results!.players.map((p) => [p.id, p.total]));
      const discardBefore = g.discard.length;
      const soldCount = seats.reduce((n, s) => n + g.players[s].sale.length, 0);
      for (const s of seats) act(r, g, s, { type: "confirm", confirmed: true });
      for (const s of seats) expect(g.players[s].gold).toBe(before[s] + totals[s]);
      expect(g.discard.length).toBeGreaterThanOrEqual(discardBefore + soldCount);
    }
    expect(g.phase).toBe("finished");
    expect(g.turns).toHaveLength(5);
    const best = Math.max(...seats.map((s) => g.players[s].gold));
    expect(g.winners).toEqual(seats.filter((s) => g.players[s].gold === best));
  });

  it("Treasure Map Parts sold on earlier turns count on later turns", () => {
    const { r, g } = threePlayers();
    g.players.p1.mapPartsSold = 0;
    placeAll(r, g);
    doneAll(r, g);
    // give p1 two Map Parts from the deck by hand, sell them, confirm
    const maps = g.deck.filter((c) => c.card === "treasure_map_part").slice(0, 2);
    g.deck = g.deck.filter((c) => !maps.includes(c));
    g.players.p1.display.push(...maps);
    act(r, g, "p1", { type: "setSale", sale: maps.map((m) => ({ uid: m.uid, card: m.card })), facts: { firstTrade: false, tradedWith: [], trades: 0 } });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    expect(view(r, g, "p1").results!.players[0].saleTotal).toBe(40 + 80);
    for (const s of seats) act(r, g, s, { type: "confirm", confirmed: true });
    expect(g.players.p1.mapPartsSold).toBe(2);
  });
});

describe("manual tools", () => {
  it("need a reason, and every use is logged", () => {
    const { r, g } = threePlayers();
    placeAll(r, g);
    expect(() => act(r, g, "p1", { type: "manual", tool: { kind: "gold", amount: 50 }, reason: " " })).toThrow(/Say why/);
    act(r, g, "p1", { type: "manual", tool: { kind: "gold", amount: 50 }, reason: "Shadow Purse" });
    expect(g.players.p1.gold).toBe(250);
    expect(g.log.at(-1)).toMatchObject({ kind: "manual", text: "Djo took 50 gold from the bank (manual: Shadow Purse)." });
  });
  it("destroying a card counts for Hungry Idol this turn", () => {
    const { r, g } = threePlayers();
    placeAll(r, g);
    act(r, g, "p1", { type: "manual", tool: { kind: "destroy", uid: g.players.p1.display[0].uid }, reason: "Jade Necklace" });
    expect(g.players.p1.destroyedThisTurn).toBe(1);
  });
});
