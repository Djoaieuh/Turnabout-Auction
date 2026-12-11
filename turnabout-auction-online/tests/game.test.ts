import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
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
/** Sell phase, Step 2: everyone answers their priority actions with a simple legal answer, one priority at a time. */
const actAll = (r: Rules, g: GameState) => {
  for (let k = 0; k < 30 && g.phase === "actions"; k++) {
    for (const s of seats) {
      const v = view(r, g, s);
      const mine = v.results!.players.find((x) => x.id === s)!;
      for (const x of mine.actions.filter((y) => !y.done && y.priority === v.actionLevel)) {
        if (g.phase !== "actions" || g.actionLevel !== x.priority) break;
        const sold = new Set(mine.units.map((u) => u.uid.split("#")[0]));
        const held = [...g.players[s].reserve, ...g.players[s].display].filter((c) => !sold.has(c.uid));
        const answer = x.kind === "eye" || x.kind === "pearls" ? [...sold].find((u) => !Object.values(g.players[s].actions).includes(u))
          : x.kind === "beads" ? held[0]?.uid : x.kind === "yinyang" ? null : [];
        act(r, g, s, { type: "act", key: x.key, answer });
      }
    }
  }
};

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
    const noEra = cards.filter((c) => !c.era).reduce((s, c) => s + c.copies, 0); // none since 0.3 (Convincing Forgery removed)
    expect(total).toBe(4 * 48 + noEra);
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
          if (c.card === "captains_trophy_chest") continue; // only sold with 3 Eras inside

          const set = cards.find((x) => x.id === c.card)!.set;
          bySet.set(set, [...(bySet.get(set) ?? []), { uid: c.uid, card: c.card }]);
        }
        const best = [...bySet.values()].sort((a, b) => b.length - a.length)[0] ?? [];
        act(r, g, s, { type: "setSale", sale: best, facts: { firstTrade: false, tradedWith: [], trades: 0 } });
        act(r, g, s, { type: "lock", locked: true });
      }
      actAll(r, g);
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

  it("Captain Kidd's Lost Treasure: destroyed with its ability it goes on a shared pile that every sold one counts", () => {
    const { r, g } = threePlayers();
    placeAll(r, g);
    const lt = g.deck.filter((c) => c.card === "captain_kidds_lost_treasure").slice(0, 3);
    g.deck = g.deck.filter((c) => !lt.includes(c));
    g.players.p1.display.push(lt[0]);
    g.players.p2.display.push(lt[1]);
    g.players.p3.display.push(lt[2]);
    act(r, g, "p1", { type: "ability", uid: lt[0].uid });
    act(r, g, "p2", { type: "ability", uid: lt[1].uid });
    expect(g.lostTreasures).toBe(2);
    expect(g.players.p1.pending[0]).toMatchObject({ kind: "place", source: "captain_kidds_lost_treasure" });
    expect((g.players.p1.pending[0] as { cards: unknown[] }).cards).toHaveLength(2);
    for (const s of ["p1", "p2"]) act(r, g, s, { type: "resolve", id: g.players[s].pending[0].id, reserve: [] });
    doneAll(r, g);
    act(r, g, "p3", { type: "setSale", sale: [{ uid: lt[2].uid, card: lt[2].card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    actAll(r, g);
    expect(view(r, g, "p3").results!.players.find((x) => x.id === "p3")!.saleTotal).toBe(40 + 2 * 40); // the other players' count too
  });
});

describe("0.4: the Sell phase steps and priority actions", () => {
  const facts = { firstTrade: false, tradedWith: [], trades: 0 };
  /** Moves the first copy of each card id from the deck to the player's display. */
  const take = (g: GameState, seat: string, ...ids: string[]) => ids.map((id) => {
    const k = g.deck.findIndex((c) => c.card === id);
    const [c] = k >= 0 ? g.deck.splice(k, 1) : [{ uid: `x${Math.random()}`, card: id }];
    g.players[seat].display.push(c);
    return c;
  });
  /** A game in its selling phase. */
  const start = () => { const { r, g } = threePlayers(); placeAll(r, g); doneAll(r, g); return { r, g }; };

  it("Sacrificial Bowl (Priority +1): chosen from the hand once the sales are flipped, destroyed at the sale", () => {
    const { r, g } = start();
    const [bowl, lyre, flute] = take(g, "p1", "sacrificial_bowl", "lyre_of_apollo", "pans_flute");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: bowl.uid, card: bowl.card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    expect([g.phase, g.actionLevel]).toEqual(["actions", 1]);
    expect(view(r, g, "p2").sales!.p1).toEqual([{ uid: bowl.uid, card: bowl.card }]); // flipped: everyone sees it
    expect(() => act(r, g, "p2", { type: "act", key: bowl.uid, answer: [] })).toThrow(/nothing to answer/);
    expect(() => act(r, g, "p1", { type: "act", key: bowl.uid, answer: [bowl.uid] })).toThrow(/from your hand/);
    act(r, g, "p1", { type: "act", key: bowl.uid, answer: [lyre.uid, flute.uid] });
    expect(g.phase).toBe("results");
    const mine = view(r, g, "p1").results!.players.find((p) => p.id === "p1")!;
    expect(mine.units[0].value).toBe((30 + 60) * 2); // both from The Arts
    for (const s of seats) act(r, g, s, { type: "confirm", confirmed: true });
    expect(g.discard.some((c) => c.uid === lyre.uid) && g.discard.some((c) => c.uid === flute.uid)).toBe(true);
  });
  it("priorities go highest first: the Eye of Ra (+3) is answered before the Pearls and the Beads (+1); each player orders their own", () => {
    const { r, g } = start();
    const [eye, pearls, mask, beads, shinobi, lyre] = take(g, "p1", "eye_of_ra", "cleopatras_pearls", "golden_scarab", "sacred_prayer_beads", "shinobi_mask", "lyre_of_apollo");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: eye.uid, card: eye.card }, { uid: pearls.uid, card: pearls.card }, { uid: mask.uid, card: mask.card }] });
    act(r, g, "p2", { type: "setSale", sale: [] });
    g.players.p2.display.push(beads, shinobi);
    g.players.p1.display.splice(g.players.p1.display.indexOf(beads), 1);
    g.players.p1.display.splice(g.players.p1.display.indexOf(shinobi), 1);
    act(r, g, "p2", { type: "setSale", sale: [{ uid: shinobi.uid, card: shinobi.card, attached: [{ uid: beads.uid, card: beads.card }] }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    expect(g.actionLevel).toBe(3);
    expect(() => act(r, g, "p1", { type: "act", key: pearls.uid, answer: mask.uid })).toThrow(); // the +3 actions come first
    act(r, g, "p1", { type: "act", key: `eye:${eye.uid}`, answer: eye.uid });
    expect(g.actionLevel).toBe(3); // p2 hasn't answered the Eye yet
    act(r, g, "p2", { type: "act", key: `eye:${eye.uid}`, answer: beads.uid });
    expect(g.actionLevel).toBe(1);
    // p2's Beads were destroyed by the Eye: only p1's Pearls are left
    expect(view(r, g, "p2").results!.players.find((x) => x.id === "p2")!.actions.filter((x) => !x.done)).toEqual([]);
    act(r, g, "p1", { type: "act", key: pearls.uid, answer: mask.uid });
    expect(g.phase).toBe("results");
    expect(g.players.p1.actionOrder).toEqual([`eye:${eye.uid}`, pearls.uid]);
    void lyre;
  });
  it("Torch of the Last Day (Priority +2): on the last turn it draws 3 onto the display, and you destroy any of them", () => {
    const { r, g } = start();
    g.turn = g.lastTurn;
    const [torch] = take(g, "p1", "torch_of_the_last_day");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: torch.uid, card: torch.card }] });
    const deck = g.deck.length;
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    expect(g.actionLevel).toBe(2);
    const drew = g.players.p1.torchDrawn[torch.uid];
    expect([drew.length, g.deck.length]).toEqual([3, deck - 3]);
    expect(drew.every((u) => g.players.p1.display.some((c) => c.uid === u))).toBe(true);
    const other = g.players.p1.display.find((c) => c.uid !== torch.uid && !drew.includes(c.uid))!;
    expect(() => act(r, g, "p1", { type: "act", key: torch.uid, answer: [other.uid] })).toThrow(/drew/);
    act(r, g, "p1", { type: "act", key: torch.uid, answer: drew.slice(0, 2) });
    expect(view(r, g, "p1").results!.players.find((p) => p.id === "p1")!.saleTotal).toBe(50 + 80);
  });
  it("Torch of the Last Day does nothing before the last turn", () => {
    const { r, g } = start();
    const [torch] = take(g, "p1", "torch_of_the_last_day");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: torch.uid, card: torch.card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    expect(g.phase).toBe("results");
  });
  it("Sacred Prayer Beads: the chosen artefact goes back into the deck straight away", () => {
    const { r, g } = start();
    const [shinobi, beads, sarco] = take(g, "p1", "shinobi_mask", "sacred_prayer_beads", "mummys_sarcophagus");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: shinobi.uid, card: shinobi.card, attached: [{ uid: beads.uid, card: beads.card }] }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    act(r, g, "p1", { type: "act", key: beads.uid, answer: sarco.uid });
    expect(g.deck.some((c) => c.uid === sarco.uid)).toBe(true);
    expect(view(r, g, "p1").results!.players.find((p) => p.id === "p1")!.units.find((u) => u.uid === shinobi.uid)!.value).toBe(60 + 250);
  });
  it("a container can't be stored in a container, and an artefact has at most 1 attachment", () => {
    const { r, g } = start();
    const [wagon, box, s1, s2, bust] = take(g, "p1", "imperial_war_wagon", "cleopatras_jewelry_box", "prophetic_scroll", "prophetic_scroll", "marble_bust");
    const n = (c: { uid: string; card: string }) => ({ uid: c.uid, card: c.card });
    act(r, g, "p1", { type: "setSale", sale: [{ ...n(wagon), stored: [n(box)] }] });
    expect(() => act(r, g, "p1", { type: "lock", locked: true })).toThrow(/container/);
    act(r, g, "p1", { type: "setSale", sale: [{ ...n(bust), attached: [n(s1), n(s2)] }] });
    expect(() => act(r, g, "p1", { type: "lock", locked: true })).toThrow(/1 attachment/);
  });
  it("Captain's Trophy Chest can only be sold with 3 Eras inside, Pirate not counted", () => {
    const { r, g } = start();
    const [chest, lyre, mask, map, shinobi] = take(g, "p1", "captains_trophy_chest", "lyre_of_apollo", "mummys_mask", "smugglers_secret_map", "shinobi_mask");
    const n = (c: { uid: string; card: string }) => ({ uid: c.uid, card: c.card });
    act(r, g, "p1", { type: "setSale", sale: [{ ...n(chest), stored: [n(lyre), n(mask), n(map)] }] });
    expect(() => act(r, g, "p1", { type: "lock", locked: true })).toThrow(/3 different Eras/);
    act(r, g, "p1", { type: "setSale", sale: [{ ...n(chest), stored: [n(lyre), n(mask), n(shinobi)] }] });
    act(r, g, "p1", { type: "lock", locked: true });
  });
  it("an artefact in an Imperial War Wagon counts as Feudal Japan for an Attachment: Feudal Japan", () => {
    const { r, g } = start();
    const [wagon, lyre, beads] = take(g, "p1", "imperial_war_wagon", "lyre_of_apollo", "sacred_prayer_beads");
    const n = (c: { uid: string; card: string }) => ({ uid: c.uid, card: c.card });
    act(r, g, "p1", { type: "setSale", sale: [{ ...n(lyre), attached: [n(beads)] }] });
    expect(() => act(r, g, "p1", { type: "lock", locked: true })).toThrow(/can't be attached/);
    act(r, g, "p1", { type: "setSale", sale: [{ ...n(wagon), stored: [{ ...n(lyre), attached: [n(beads)] }] }] });
    act(r, g, "p1", { type: "lock", locked: true });
  });
  it("Eye of Ra: every player with a sale picks what they destroy in Step 2", () => {
    const { r, g } = start();
    const [eye] = take(g, "p1", "eye_of_ra");
    const [bust, head] = take(g, "p2", "marble_bust", "marble_head");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: eye.uid, card: eye.card }] });
    act(r, g, "p2", { type: "setSale", sale: [{ uid: bust.uid, card: bust.card }, { uid: head.uid, card: head.card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    const p2 = () => view(r, g, "p2").results!.players.find((p) => p.id === "p2")!;
    expect([g.phase, g.actionLevel]).toEqual(["actions", 3]);
    expect(p2().actions.map((x) => x.key)).toEqual([`eye:${eye.uid}`]);
    expect(() => act(r, g, "p2", { type: "confirm", confirmed: true })).toThrow(/can't do that now/);
    act(r, g, "p2", { type: "act", key: `eye:${eye.uid}`, answer: head.uid });
    act(r, g, "p1", { type: "act", key: `eye:${eye.uid}`, answer: eye.uid });
    expect(g.phase).toBe("results"); // p3 sells nothing: nothing to pick
    expect(p2().units.map((u) => u.name)).toEqual(["Marble Bust"]);
    expect(p2().gold).toEqual([{ source: "Eye of Ra (Marble Head destroyed)", amount: 100 }]);
  });
  it("two Eyes of Ra and one artefact on sale: the second Eye has nothing left to take", () => {
    const { r, g } = start();
    const [eye1] = take(g, "p1", "eye_of_ra");
    const [eye2] = take(g, "p3", "eye_of_ra");
    const [bust] = take(g, "p2", "marble_bust");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: eye1.uid, card: eye1.card }] });
    act(r, g, "p3", { type: "setSale", sale: [{ uid: eye2.uid, card: eye2.card }] });
    act(r, g, "p2", { type: "setSale", sale: [{ uid: bust.uid, card: bust.card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    act(r, g, "p2", { type: "act", key: `eye:${eye1.uid}`, answer: bust.uid });
    act(r, g, "p2", { type: "act", key: `eye:${eye2.uid}`, answer: null });
    expect(g.players.p2.actions[`eye:${eye2.uid}`]).toBe(false);
    act(r, g, "p1", { type: "act", key: `eye:${eye1.uid}`, answer: eye1.uid });
    act(r, g, "p1", { type: "act", key: `eye:${eye2.uid}`, answer: null });
    act(r, g, "p3", { type: "act", key: `eye:${eye1.uid}`, answer: eye2.uid });
    act(r, g, "p3", { type: "act", key: `eye:${eye2.uid}`, answer: null });
    expect(g.phase).toBe("results");
    const p2 = view(r, g, "p2").results!.players.find((p) => p.id === "p2")!;
    expect(p2.gold.map((x) => x.amount)).toEqual([2 * (r.catalog.get("marble_bust")!.baseValue ?? 0)]);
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

describe("in-game trading", () => {
  const ready = () => {
    const { r, g } = threePlayers();
    act(r, g, "p1", { type: "place", reserve: g.players.p1.drawn.slice(0, 2).map((c) => c.uid) });
    act(r, g, "p2", { type: "place", reserve: g.players.p2.drawn.slice(0, 2).map((c) => c.uid) });
    act(r, g, "p3", { type: "place", reserve: [] });
    return { r, g, a: g.players.p1, b: g.players.p2, c: g.players.p3 };
  };

  it("swaps everything at once: face up to display, face down to reserve, gold both ways, commission to both", () => {
    const { r, g, a, b } = ready();
    const up = a.display[0], down = a.reserve[0], want = b.display[0];
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [up.uid], reserve: [down.uid], gold: 50 }, ask: { display: [want.uid], gold: 0 }, note: "trust me" });
    const o = g.offers[0];
    // the receiver only sees how many face-down cards are offered
    const seen = view(r, g, "p2").offers[0];
    expect(seen.give.reserve).toEqual([]);
    expect(seen.give.reserveCount).toBe(1);
    expect(JSON.stringify(view(r, g, "p2"))).not.toContain(down.uid);
    act(r, g, "p2", { type: "acceptOffer", id: o.id });
    expect(b.display.map((c) => c.uid)).toContain(up.uid);
    expect(b.reserve.map((c) => c.uid)).toContain(down.uid);
    expect(a.display.map((c) => c.uid)).toContain(want.uid);
    expect(a.gold).toBe(200 - 50 + 50);
    expect(b.gold).toBe(200 + 50 + 50);
    expect(g.firstTrade).toMatchObject({ a: "p1", b: "p2", amount: 50 });
    expect(a.facts).toEqual({ firstTrade: true, tradedWith: ["p2"], trades: 1 });
    expect(b.history[up.uid]).toMatchObject({ byTrade: true });
    expect(g.trades[0]).toMatchObject({ first: true, commission: 50, aGave: { faceDown: 1, gold: 50 }, bGave: { faceDown: 0, gold: 0 } });
    expect(g.log.at(-1)!.text).toMatch(/First trade of the turn: \+50 gold each/);
  });

  it("only the first trade of the turn pays the commission", () => {
    const { r, g, a, c } = ready();
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0 } });
    act(r, g, "p2", { type: "acceptOffer", id: g.offers[0].id });
    act(r, g, "p3", { type: "offer", to: "p1", give: { display: [c.display[0].uid], reserve: [], gold: 0 }, ask: { display: [], gold: 5 } });
    act(r, g, "p1", { type: "acceptOffer", id: g.offers[1].id });
    expect(g.trades[1]).toMatchObject({ first: false, commission: 0 });
    expect(a.facts.trades).toBe(2);
    expect(a.facts.tradedWith.sort()).toEqual(["p2", "p3"]);
  });

  it("refuses face-down cards into a full reserve, and voids offers whose cards moved", () => {
    const { r, g, a, b } = ready();
    // fill p2's reserve to 4 by moving display cards there by hand
    act(r, g, "p2", { type: "manual", tool: { kind: "moveCard", uid: b.display[0].uid, to: "reserve" }, reason: "test" });
    act(r, g, "p2", { type: "manual", tool: { kind: "moveCard", uid: b.display[0].uid, to: "reserve" }, reason: "test" });
    expect(b.reserve.length).toBe(4);
    expect(() => act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [a.reserve[0].uid], gold: 0 }, ask: { display: [], gold: 0 } })).toThrow(/reserve would hold more than 4/);
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [a.display[0].uid], reserve: [], gold: 0 }, ask: { display: [], gold: 0 } });
    act(r, g, "p1", { type: "offer", to: "p3", give: { display: [a.display[0].uid], reserve: [], gold: 0 }, ask: { display: [], gold: 0 } });
    act(r, g, "p2", { type: "acceptOffer", id: g.offers[0].id });
    expect(g.offers[1]).toMatchObject({ status: "void" });
  });

  it("counter, decline and cancel; open offers are cancelled when trading ends", () => {
    const { r, g, a, b } = ready();
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 30 }, ask: { display: [b.display[0].uid], gold: 0 } });
    act(r, g, "p2", { type: "offer", to: "p1", give: { display: [b.display[0].uid], reserve: [], gold: 0 }, ask: { display: [], gold: 60 }, counterOf: g.offers[0].id });
    expect(g.offers[0]).toMatchObject({ status: "declined", reason: "Countered." });
    expect(() => act(r, g, "p2", { type: "cancelOffer", id: g.offers[0].id })).toThrow();
    act(r, g, "p1", { type: "declineOffer", id: g.offers[1].id });
    act(r, g, "p1", { type: "offer", to: "p3", give: { display: [a.display[0].uid], reserve: [], gold: 0 }, ask: { display: [], gold: 0 } });
    doneAll(r, g);
    expect(g.phase).toBe("sell");
    expect(g.offers[2]).toMatchObject({ status: "cancelled", reason: "Trading ended." });
  });

  it("you can offer reserve cards face down but never ask for them", () => {
    const { r, g, b } = ready();
    expect(() => act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 10 }, ask: { display: [b.reserve[0].uid], gold: 0 } })).toThrow(/only ask for cards on display/);
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0, reserveCount: 2 } as never });
    expect(g.offers.at(-1)!.ask).toEqual({ display: [], gold: 0 });
  });

  it("after a decline the proposer waits 15 seconds before proposing to that player again", () => {
    vi.useFakeTimers();
    try {
      const { r, g } = ready();
      const offer = (from: string, to: string) => act(r, g, from, { type: "offer", to, give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0 } });
      offer("p1", "p2");
      act(r, g, "p2", { type: "declineOffer", id: g.offers.at(-1)!.id });
      expect(() => offer("p1", "p2")).toThrow(/propose again in 15 s/);
      expect(view(r, g, "p1").offerCooldown).toEqual({ p2: 15000 });
      offer("p1", "p3"); // other players are fine
      offer("p2", "p1"); // and the decliner can still propose
      vi.advanceTimersByTime(14_000);
      expect(() => offer("p1", "p2")).toThrow(/in 1 s/);
      vi.advanceTimersByTime(1_000);
      offer("p1", "p2");
      expect(view(r, g, "p1").offerCooldown).toEqual({});
      // cancelling or countering doesn't start a cooldown
      act(r, g, "p2", { type: "offer", to: "p1", give: { display: [], reserve: [], gold: 5 }, ask: { display: [], gold: 0 }, counterOf: g.offers.at(-1)!.id });
      offer("p1", "p2");
    } finally { vi.useRealTimers(); }
  });

  it("a sale uses the trades the server saw, not what the client says", () => {
    const { r, g, a } = ready();
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0 } });
    act(r, g, "p2", { type: "acceptOffer", id: g.offers[0].id });
    doneAll(r, g);
    act(r, g, "p1", { type: "setSale", sale: [{ uid: a.display[0].uid, card: a.display[0].card }], facts: { firstTrade: false, tradedWith: [], trades: 0 } });
    expect(a.facts).toEqual({ firstTrade: true, tradedWith: ["p2"], trades: 1 });
  });
});

describe("abilities during trading and next-turn draws", () => {
  const give = (g: GameState, seat: string, card: string, zone: "reserve" | "display") => {
    const c = { uid: `x${g.nextUid++}`, card };
    g.players[seat][zone].push(c);
    return c;
  };
  const toTrade = () => { const { r, g } = threePlayers(); placeAll(r, g); return { r, g }; };

  it("Explorer's Golden Compass: after a trade, search the deck for an artefact from the Set of one you received", () => {
    const { r, g } = toTrade();
    const compass = give(g, "p1", "explorers_golden_compass", "display");
    expect(() => act(r, g, "p1", { type: "ability", uid: compass.uid, target: "lyre_of_apollo" })).toThrow(/right after a trade/);
    const lyre = give(g, "p2", "lyre_of_apollo", "display");
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 10 }, ask: { display: [lyre.uid], gold: 0 } });
    act(r, g, "p2", { type: "acceptOffer", id: g.offers.at(-1)!.id });
    expect(() => act(r, g, "p1", { type: "ability", uid: compass.uid, target: "mummys_mask" })).toThrow(/received in that trade/);
    act(r, g, "p1", { type: "ability", uid: compass.uid, target: "lyre_of_apollo" });
    expect(g.discard.at(-1)).toEqual(compass);
    const q = g.players.p1.pending[0] as Extract<GameState["players"][string]["pending"][number], { kind: "search" }>;
    expect(q.kind).toBe("search");
    expect(q.options.every((id) => cards.find((c) => c.id === id)!.set === "The Arts")).toBe(true);
    act(r, g, "p1", { type: "resolve", id: q.id, card: q.options[0] });
    const place = g.players.p1.pending[0];
    expect(place.kind).toBe("place");
    act(r, g, "p1", { type: "resolve", id: place.id, reserve: [] });
    expect(g.players.p1.display.at(-1)!.card).toBe(q.options[0]);
  });
  it("Golden Buddha: worth 0 when sold the turn you drew it, but not when you got it in a trade", () => {
    const { r, g } = toTrade();
    const drawn = give(g, "p1", "golden_buddha", "display");
    g.players.p1.history[drawn.uid] = { obtainedTurn: g.turn, byTrade: false, drawnTurn: g.turn };
    const traded = give(g, "p2", "golden_buddha", "display");
    g.players.p2.history[traded.uid] = { obtainedTurn: g.turn, byTrade: true };
    doneAll(r, g);
    act(r, g, "p1", { type: "setSale", sale: [{ uid: drawn.uid, card: drawn.card }] });
    act(r, g, "p2", { type: "setSale", sale: [{ uid: traded.uid, card: traded.card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    const res = view(r, g, "p1").results!.players;
    expect([res[0].saleTotal, res[1].saleTotal]).toEqual([0, 250]);
  });

  it("Omen Stone keeps one of three on display and destroys the other two", () => {
    const { r, g } = toTrade();
    const stone = give(g, "p1", "omen_stone", "display");
    const before = g.discard.length;
    act(r, g, "p1", { type: "ability", uid: stone.uid });
    const q = g.players.p1.pending[0] as Extract<GameState["players"][string]["pending"][number], { kind: "keepOne" }>;
    act(r, g, "p1", { type: "resolve", id: q.id, uid: q.cards[1].uid });
    expect(g.players.p1.display.at(-1)!.uid).toBe(q.cards[1].uid);
    expect(g.discard.length).toBe(before + 3);
  });

  it("Grappling Hook makes every other player with a reserve reveal one", () => {
    const { r, g } = toTrade();
    const hook = give(g, "p1", "spymasters_mirror", "reserve");
    const theirs = give(g, "p2", "lyre_of_apollo", "reserve");
    act(r, g, "p1", { type: "ability", uid: hook.uid });
    expect(g.players.p1.display.map((c) => c.uid)).toContain(hook.uid);
    const q = g.players.p2.pending[0];
    expect(q.kind).toBe("revealOne");
    expect(g.players.p3.pending).toEqual([]); // empty reserve: nothing to reveal
    act(r, g, "p2", { type: "resolve", id: q.id, uid: theirs.uid });
    expect(g.players.p2.history[theirs.uid].revealedTurn).toBe(1);
  });

  it("Spymaster's Mirror: revealing with the ordinary Reveal button answers it", () => {
    const { r, g } = toTrade();
    const mirror = give(g, "p1", "spymasters_mirror", "reserve");
    const theirs = give(g, "p2", "lyre_of_apollo", "reserve");
    give(g, "p2", "marble_head", "reserve");
    act(r, g, "p1", { type: "ability", uid: mirror.uid });
    expect(g.players.p2.pending[0].kind).toBe("revealOne");
    act(r, g, "p2", { type: "reveal", uid: theirs.uid });
    expect(g.players.p2.pending).toEqual([]);
    expect(g.players.p2.display.map((c) => c.uid)).toContain(theirs.uid);
    expect(g.players.p2.reserve).toHaveLength(1); // only one reveal
    expect(g.events.filter((e) => e.type === "revealed").at(-1)!.data).toMatchObject({ why: "spymasters_mirror", by: "p1" });
  });

  it("Spymaster's Mirror never waits on an empty reserve (no more hardlock)", () => {
    const { r, g } = toTrade();
    // the stuck state from a live game: asked to reveal, nothing left in reserve
    g.players.p2.pending.push({ id: "q999", kind: "revealOne", source: "spymasters_mirror", by: "p1" });
    expect(g.players.p2.reserve).toEqual([]);
    act(r, g, "p1", { type: "doneTrading", done: true }); // any move tidies it up
    expect(g.players.p2.pending).toEqual([]);
    act(r, g, "p2", { type: "doneTrading", done: true }); // and p2 can carry on
    expect(g.players.p2.doneTrading).toBe(true);
  });

  it("the host can make everyone ready when the game is stuck, in any phase", () => {
    const { r, g } = toTrade();
    // the softlock from a live game: an Omen Stone choice and a Spymaster's Mirror waiting on p2, who can't answer
    give(g, "p2", "lyre_of_apollo", "reserve");
    g.players.p2.pending.push({ id: "q901", kind: "keepOne", source: "omen_stone", cards: [{ uid: "z1", card: "marble_head" }, { uid: "z2", card: "golden_buddha" }] });
    g.players.p2.pending.push({ id: "q902", kind: "revealOne", source: "spymasters_mirror", by: "p1" });
    expect(() => act(r, g, "p2", { type: "forceReady" })).toThrow(/created the game/); // host only
    act(r, g, "p1", { type: "forceReady" });
    expect(g.phase).toBe("sell");
    expect(g.players.p2.pending).toEqual([]);
    expect(g.players.p2.display.map((c) => c.card)).toEqual(expect.arrayContaining(["golden_buddha", "lyre_of_apollo"])); // kept the higher base, revealed its reserve card
    expect(g.log.at(-1)!.text).toMatch(/made everyone ready/);
    // selling: an invalid sale can't block the table either
    g.players.p3.sale = [{ uid: "nope", card: "marble_head" }];
    act(r, g, "p1", { type: "forceReady" });
    expect(g.phase).toBe("results");
    expect(g.players.p3.sale).toEqual([]);
    // results: nobody has to confirm
    act(r, g, "p1", { type: "forceReady" });
    expect(g.phase).toBe("draw");
    expect(g.turn).toBe(2);
    // drawing: everyone's new cards go on display
    act(r, g, "p1", { type: "forceReady" });
    expect(g.phase).toBe("trade");
    for (const s of ["p1", "p2", "p3"]) expect(g.players[s].drawn).toEqual([]);
  });

  it("Shadow Purse steals the First Trade Commission from one of the two players", () => {
    const { r, g } = toTrade();
    const purse = give(g, "p3", "shadow_purse", "reserve");
    expect(() => act(r, g, "p3", { type: "ability", uid: purse.uid, target: "p1" })).toThrow(/first trade/);
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0 } });
    act(r, g, "p2", { type: "acceptOffer", id: g.offers[0].id });
    const p1 = g.players.p1.gold, p3 = g.players.p3.gold;
    act(r, g, "p3", { type: "ability", uid: purse.uid, target: "p1" });
    expect(g.players.p1.gold).toBe(p1 - 50);
    expect(g.players.p3.gold).toBe(p3 + 50);
    expect(() => act(r, g, "p3", { type: "ability", uid: purse.uid, target: "p2" })).toThrow();
  });

  it("Mummy's Mask destroys itself when it's put on display", () => {
    const { r, g } = toTrade();
    const mask = give(g, "p1", "mummys_mask", "reserve");
    act(r, g, "p1", { type: "reveal", uid: mask.uid });
    expect(g.players.p1.display.map((c) => c.uid)).not.toContain(mask.uid);
    expect(g.discard.at(-1)).toEqual(mask);
  });

  it("next-turn effects change the draw: extra and none", () => {
    const { r, g } = threePlayers();
    placeAll(r, g); doneAll(r, g);
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    g.nextDraw = { extra: { p2: 2 }, none: { p3: true }, exactly: null, destroyAfterDraw: {} };
    const held = g.players.p2.reserve.length + g.players.p2.display.length;
    for (const s of seats) act(r, g, s, { type: "confirm", confirmed: true });
    expect(g.turn).toBe(2);
    expect(g.players.p3.drawn.length).toBe(0); // can't draw
    expect(g.players.p2.drawn.length).toBe(9 - held + 2); // back to a full hand of 9, plus 2 extra
  });
  it("Necklace of Quetzalcoatl: destroy 2 at the end of the draw phase, after placing, even without drawing", () => {
    const { r, g } = threePlayers();
    placeAll(r, g); doneAll(r, g);
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    g.nextDraw = { extra: {}, none: { p1: true }, exactly: null, destroyAfterDraw: { p1: 2 } };
    for (const s of seats) act(r, g, s, { type: "confirm", confirmed: true });
    const p1 = g.players.p1;
    expect([p1.drawn.length, p1.pending.length, p1.placed]).toEqual([0, 0, true]); // nothing to place yet
    act(r, g, "p2", { type: "place", reserve: [] });
    act(r, g, "p3", { type: "place", reserve: [] });
    expect(g.phase).toBe("draw"); // the draw phase ends with the Necklace
    expect(p1.pending[0]).toMatchObject({ kind: "destroy", count: 2 });
    expect(() => act(r, g, "p2", { type: "unplace" })).toThrow(/already placed/);
    act(r, g, "p1", { type: "resolve", id: p1.pending[0].id, uids: [p1.display[0].uid, p1.display[1].uid] });
    expect([p1.display.length, p1.destroyedThisTurn, g.phase]).toEqual([7, 2, "trade"]);
  });

  it("the engine reports next-turn draws in a form the table can apply", () => {
    const { r, g } = threePlayers();
    placeAll(r, g); doneAll(r, g);
    const sc = give(g, "p1", "cursed_scepter", "display");
    act(r, g, "p1", { type: "setSale", sale: [{ uid: sc.uid, card: sc.card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    for (const s of seats) act(r, g, s, { type: "confirm", confirmed: true });
    expect(g.turn).toBe(2);
    const sizes = seats.map((s) => g.players[s].drawn.length + g.players[s].reserve.length + g.players[s].display.length);
    expect(sizes).toEqual([9, 10, 10]);
  });

  it("rematch puts the same players back in the lobby", () => {
    const { r, g } = threePlayers();
    (g as { phase: string }).phase = "finished";
    act(r, g, "p1", { type: "rematch" });
    expect(g.phase).toBe("lobby");
    expect(Object.values(g.players).map((p) => p.gold)).toEqual([200, 200, 200]);
    expect(g.seats.map((s) => s.name)).toEqual(["Djo", "Ry", "Clo"]);
  });
});

describe("French", () => {
  it("writes the log, refusals, offer reasons and sale results in both languages", () => {
    const { r, g } = threePlayers();
    placeAll(r, g);
    expect(g.log.at(-1)).toMatchObject({ text: "Trading phase.", fr: "Phase d'échange." });
    try {
      act(r, g, "p1", { type: "offer", to: "p1", give: { display: [], reserve: [], gold: 0 }, ask: { display: [], gold: 0 } });
      throw new Error("should have been refused");
    } catch (e) {
      expect(e).toBeInstanceOf(RuleError);
      expect((e as RuleError).message).toBe("Choose another player.");
      expect((e as RuleError).fr).toBe("Choisissez un autre joueur.");
    }
    act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0 } });
    doneAll(r, g);
    expect(g.offers[0]).toMatchObject({ status: "cancelled", reason: "Trading ended.", reasonFr: "La phase d'échange est terminée." });
    const a = g.players.p1;
    act(r, g, "p1", { type: "setSale", sale: [{ uid: a.display[0].uid, card: a.display[0].card }] });
    for (const s of seats) act(r, g, s, { type: "lock", locked: true });
    const v = view(r, g, "p1");
    const en = v.results!.players[0].units[0].line, fr = v.resultsFr!.players[0].units[0].line;
    expect(en).toMatch(/^Base \d+/);
    expect(fr).toMatch(/^Base \d+/);
    expect(v.resultsFr!.players[0].units[0].name).toBe(cards.find((c) => c.id === a.display[0].card)!.fr.name);
    // everything French that the server wrote this game, with no English left in it
    for (const e of g.log.filter((x) => x.kind === "game")) expect(e.fr, e.text).not.toMatch(/\b(the|and|draws|joined|phase\.)\b/);
  });
});

describe("game data export", () => {
  it("records the whole game and turns it into tables", async () => {
    const { gameExport, exportTables } = await import("../src/game/export.js");
    const { r, g } = threePlayers();
    for (let turn = 1; turn <= 5; turn++) {
      for (const s of seats) {
        const p = g.players[s];
        for (const q of [...p.pending]) if (q.kind === "destroy") act(r, g, s, { type: "resolve", id: q.id, uids: [...p.drawn, ...p.display].slice(0, q.count).map((c) => c.uid) });
        // keep one card face down so it can be traded
        act(r, g, s, { type: "place", reserve: p.reserve.length < 4 && p.drawn.length ? [p.drawn[0].uid] : [] });
      }
      if (turn === 1) {
        const a = g.players.p1, b = g.players.p2;
        act(r, g, "p1", { type: "offer", to: "p2", give: { display: [], reserve: [a.reserve[0].uid], gold: 0 }, ask: { display: [b.display[0].uid], gold: 0 } });
        const hidden = a.reserve[0].card;
        act(r, g, "p2", { type: "acceptOffer", id: g.offers[0].id });
        act(r, g, "p3", { type: "offer", to: "p1", give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0 } });
        act(r, g, "p1", { type: "declineOffer", id: g.offers[1].id });
        expect(g.events.find((e) => e.type === "trade")!.data).toMatchObject({ aGave: { faceDown: [hidden] } });
        // hidden cards never reach the players during the game
        expect(JSON.stringify(view(r, g, "p3"))).not.toContain('"faceDown":["');
      }
      doneAll(r, g);
      for (const s of seats) {
        const p = g.players[s];
        const c = p.display.find((x) => x.card !== "captains_trophy_chest");
        if (c) act(r, g, s, { type: "setSale", sale: [{ uid: c.uid, card: c.card }] });
        act(r, g, s, { type: "lock", locked: true });
      }
      actAll(r, g);
      for (const s of seats) act(r, g, s, { type: "confirm", confirmed: true });
    }
    expect(g.phase).toBe("finished");
    const types = new Set(g.events.map((e) => e.type));
    for (const t of ["game_start", "turn_start", "placed", "offer", "offer_closed", "trade", "sale", "game_end"]) expect(types, t).toContain(t);

    const x = gameExport(g);
    expect(x.players).toHaveLength(3);
    expect(x.players.filter((p) => p.winner).length).toBeGreaterThan(0);
    const tables = exportTables([x], r.catalog);
    const rows = (name: string) => tables[name].replace(/^﻿/, "").trim().split("\r\n");
    expect(rows("players.csv")).toHaveLength(4);
    expect(rows("turns.csv")).toHaveLength(1 + 5 * 3);
    expect(rows("sales.csv").length - 1).toBe(g.events.filter((e) => e.type === "sale").reduce((n, e) => n + (e.data.units as unknown[]).length, 0));
    expect(rows("trades.csv")).toHaveLength(2);
    expect(rows("offers.csv")[0]).toContain("outcome");
    expect(tables["offers.csv"]).toContain(",accepted,");
    expect(tables["offers.csv"]).toContain(",declined,");
    expect(rows("draws.csv").length).toBeGreaterThan(27);
    expect(rows("sales.csv")[0]).toBe("game,turn,seat,name,card,card_name,set,copied_by,base,value,gain,fixed,flat_bonus,multiplier,modifiers");
  });
});

describe("spectating", () => {
  it("lets the owner watch instead of play, seeing everything", () => {
    const r = makeRules(cards, data.version, seeded(7));
    const g = createGame(r, "G2", "Djo", "t1");
    for (const [n, t] of [["Ry", "t2"], ["Clo", "t3"], ["Elias", "t4"]]) join(g, n, t);
    expect(() => act(r, g, "p2", { type: "spectate", on: true })).toThrow(/Only the player who created/);
    act(r, g, "p1", { type: "spectate", on: true });
    // three players need four Eras: the spectator doesn't count
    act(r, g, "p1", { type: "setEras", eras: ["Egyptian", "Pirate", "Ancient Greece", "Feudal Japan"] });
    act(r, g, "p1", { type: "start" });
    expect(g.players.p1.drawn).toHaveLength(0);
    expect(g.players.p2.drawn.length).toBeGreaterThan(0);
    expect(() => act(r, g, "p1", { type: "place", reserve: [] })).toThrow(RuleError);
    expect(() => act(r, g, "p1", { type: "spectate", on: false })).toThrow(RuleError); // only in the lobby

    const v = view(r, g, "p1");
    expect(v.spectating).toBe(true);
    expect(v.players.map((p) => p.seat)).toEqual(["p2", "p3", "p4"]);
    expect(v.spectators).toEqual([{ seat: "p1", name: "Djo" }]);
    expect(v.everyone!.map((p) => p.drawn.length)).toEqual(v.players.map((p) => p.drawnCount));
    expect(view(r, g, "p2").everyone).toBeUndefined();

    for (const s of ["p2", "p3", "p4"]) act(r, g, s, { type: "place", reserve: [g.players[s].drawn[0].uid] });
    expect(g.phase).toBe("trade");
    expect(() => act(r, g, "p2", { type: "offer", to: "p1", give: { display: [], reserve: [], gold: 10 }, ask: { display: [], gold: 0 } })).toThrow(/No such player/);
    act(r, g, "p2", { type: "offer", to: "p3", give: { display: [], reserve: [g.players.p2.reserve[0].uid], gold: 0 }, ask: { display: [], gold: 0 } });
    // the spectator sees the offer and which face-down card it is; the other player doesn't see it at all
    expect(view(r, g, "p1").offers[0].give.reserve).toEqual([g.players.p2.reserve[0].uid]);
    expect(view(r, g, "p4").offers).toHaveLength(0);
    act(r, g, "p1", { type: "chat", text: "nice" });
    expect(g.log.at(-1)!.text).toBe("Djo: nice");
  });
});
