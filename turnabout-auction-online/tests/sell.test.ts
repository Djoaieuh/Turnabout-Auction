// The sell calculator against the sales Joe checked (docs/sample-sales.md), the rulebook examples
// and the Rules Audit decisions. Uses data/cards.json (run `npm run import-cards` after a card edit).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Card } from "../src/cards/types.js";
import { sell, unitValue } from "../src/engine/sell.js";
import type { PlayerInput, SaleNode, SellInput } from "../src/engine/types.js";

const cards: Card[] = JSON.parse(readFileSync(resolve(import.meta.dirname, "../data/cards.json"), "utf8")).cards;

let n = 0;
/** A sale node: c("lyre"), c("smuggling_crate", { stored: [c("ankh")] }) */
const c = (card: string, more: Partial<SaleNode> = {}): SaleNode => ({ uid: more.uid ?? `${card}-${++n}`, card, ...more });
const held = (card: string, uid = `held-${card}-${++n}`) => ({ uid, card });
const player = (id: string, sale: SaleNode[], more: Partial<PlayerInput> = {}): PlayerInput => ({ id, gold: 500, sale, ...more });
const run = (players: PlayerInput[], turn = 2, extra: Partial<SellInput> = {}) => sell({ turn, players, ...extra }, cards);
const one = (sale: SaleNode[], more: Partial<PlayerInput> = {}, turn = 2) => run([player("A", sale, more)], turn).players[0];
const value = (r: ReturnType<typeof one>, name: string) => r.units.filter((u) => u.name.startsWith(name)).map((u) => u.value);

describe("rulebook", () => {
  it("base 30, +10 and +20, then doubled, is 120", () => {
    expect(unitValue(30, [{ kind: "flat", value: 10, source: "x" }, { kind: "flat", value: 20, source: "y" }, { kind: "mult", value: 2, source: "z" }])).toBe(120);
  });
  it("a sell value is never below 0, and multipliers stack", () => {
    expect(unitValue(50, [{ kind: "flat", value: -80, source: "x" }, { kind: "mult", value: 2, source: "y" }])).toBe(0);
    expect(unitValue(10, [{ kind: "mult", value: 2, source: "x" }, { kind: "mult", value: 2, source: "y" }])).toBe(40);
  });
  it("selling both reserve cards leaves the hand empty at the reveal (Offering Bowl)", () => {
    const r = one([c("offering_bowl"), c("sun_disk")], { kept: [] });
    expect(value(r, "Offering Bowl")).toEqual([(70 + 20) * 3]);
  });
  it("breakdown reads like the spec", () => {
    const r = one([c("cleopatras_jewelry_box"), c("cleopatras_crown")]);
    expect(r.units[0].line).toBe("Base 20, +30 from Cleopatra's Crown, ×2 from Cleopatra's Jewelry Box = 100");
  });
});

describe("sample sales Joe checked", () => {
  it("1. Treasure Maps counting up, with Pile of Doubloons and Loot Sack: 740", () => {
    const r = one(
      [c("treasure_map_part"), c("treasure_map_part"), c("treasure_map_part"), c("pile_of_doubloons"), c("smugglers_account"), c("loot_sack")],
      { mapPartsSoldBefore: 1 }, 3,
    );
    expect(value(r, "Treasure Map Part")).toEqual([100, 140, 180]);
    expect(value(r, "Pile of Doubloons")).toEqual([50, 50, 50, 50]);
    expect(value(r, "Smuggler's Account")).toEqual([50]);
    expect(value(r, "Loot Sack")).toEqual([70]);
    expect(r.saleTotal).toBe(740);
  });

  const others = [player("B", [c("smugglers_account")]), player("C", [c("pile_of_doubloons")])];
  it("2a. Victor's Crown is the highest, so it's doubled twice: 230", () => {
    const r = run([player("A", [c("victors_crown"), c("wine_jug")]), ...others]).players[0];
    expect(value(r, "Victor's Crown")).toEqual([200]);
    expect(r.saleTotal).toBe(230);
  });
  it("2b. Hermes's Sandals are the highest: 340", () => {
    const sandals = c("hermess_sandals");
    const r = run([player("A", [c("victors_crown"), sandals], { state: { [sandals.uid]: { obtainedThisTurn: true } } }), ...others]).players[0];
    expect(value(r, "Hermes's Sandals")).toEqual([240]);
    expect(value(r, "Victor's Crown")).toEqual([100]);
    expect(r.saleTotal).toBe(340);
  });

  it("3a. full Marble trio: 900", () => {
    expect(one([c("marble_bust"), c("marble_head"), c("marble_legs")]).saleTotal).toBe(900);
  });
  it("3b. 4 Arts is not exactly 3: 200", () => {
    expect(one([c("marble_bust"), c("marble_head"), c("marble_legs"), c("lyre")]).saleTotal).toBe(200);
  });
  it("3c. Forgery copying the Marble Head doesn't complete the trio: 300", () => {
    const head = c("marble_head");
    const r = one([c("marble_bust"), head, c("convincing_forgery", { copies: head.uid })]);
    expect(r.units.map((u) => u.value)).toEqual([100, 100, 100]);
    expect(r.saleTotal).toBe(300);
  });

  it("4a. Temple Statue with a Pile of Doubloons (4 others): 140", () => {
    const r = one([c("temple_statue"), c("pile_of_doubloons")]);
    expect(value(r, "Temple Statue")).toEqual([100]);
    expect(r.saleTotal).toBe(140);
  });
  it("4b. Smuggling Crate turns off the Statue's and Sarcophagus's effects: 670", () => {
    const r = one([c("smuggling_crate", { stored: [c("temple_statue"), c("mummys_sarcophagus")] }), c("pile_of_doubloons")]);
    expect(r.saleTotal).toBe(670);
    expect(r.nextTurn).toEqual([]); // no "cannot draw" from a stored Sarcophagus
  });

  it("5. Mummy's Collar counts base values after the Serpent Locket: 600", () => {
    const r = one([
      c("mummys_collar"), c("ankh"),
      c("cursed_scepter", { attached: [c("serpent_locket", { stored: [c("mummys_mask")] })] }),
    ]);
    expect(value(r, "Cursed Scepter")).toEqual([90]);
    expect(value(r, "Mummy's Mask")).toEqual([150]);
    expect(value(r, "Mummy's Collar")).toEqual([240]);
    expect(r.saleTotal).toBe(600);
  });

  it("6. Sun Disk, Lens of Ra and Crown of Ra across three players", () => {
    const [a, b, cc] = run([
      player("A", [c("sun_disk", { attached: [c("lens_of_ra")] }), c("cleopatras_jewelry_box")]),
      player("B", [c("crown_of_ra"), c("treasure_map_part")]),
      player("C", [c("wine_jug")]),
    ]).players;
    expect(value(a, "Sun Disk")).toEqual([200]);
    expect(value(a, "Lens of Ra")).toEqual([120]);
    expect(value(a, "Cleopatra's Jewelry Box")).toEqual([200]);
    expect([a.total, b.saleTotal, b.total, cc.saleTotal, cc.total]).toEqual([520, 260, 280, 80, 90]);
  });

  it("7. Spear of Mercy pays the player with the least gold", () => {
    const [a, b, cc] = run([
      player("A", [c("spear_of_mercy"), c("daruma_doll")], { gold: 900 }),
      player("B", [], { gold: 1200 }),
      player("C", [], { gold: 700 }),
    ], 4).players;
    expect(a.total).toBe(320);
    expect(b.total).toBe(0);
    expect(cc.gold).toEqual([{ source: "Spear of Mercy (A)", amount: 300 }]);
  });

  const olympic = (first: SaleNode) => {
    const sandals = c("hermess_sandals");
    return run([
      player("A", [first, c("racing_chariot"), c("olympic_flame"), sandals], { firstTrade: true }),
      player("B", [c("lyre"), c("flute"), c("drum"), c("marble_bust"), c("marble_head"), c("marble_legs")]),
    ], 3).players[0];
  };
  it("8a. Golden Contract: 310", () => {
    const r = olympic(c("golden_contract"));
    expect([value(r, "Racing Chariot"), value(r, "Olympic Flame"), value(r, "Hermes's Sandals")]).toEqual([[100], [100], [70]]);
    expect(r.saleTotal).toBe(310);
  });
  it("8b. Daruma Doll: 310", () => {
    const r = olympic(c("daruma_doll"));
    expect([value(r, "Daruma Doll"), value(r, "Racing Chariot"), value(r, "Olympic Flame"), value(r, "Hermes's Sandals")]).toEqual([[40], [90], [120], [60]]);
    expect(r.saleTotal).toBe(310);
  });

  it("9. Obsidian Skull destroys the hand (Pile = 4), Heart of Obsidian pays out: 530", () => {
    const r = one([c("obsidian_skull"), c("hungry_idol")], { kept: [held("pile_of_doubloons"), held("ankh"), held("heart_of_obsidian")] });
    expect(r.destroyed.reduce((s, d) => s + d.count, 0)).toBe(6);
    expect(value(r, "Obsidian Skull")).toEqual([140]);
    expect(value(r, "Hungry Idol")).toEqual([390]);
    expect(r.saleTotal).toBe(530);
  });

  it("10a. Commander's War Fan at 6 artefacts: 320", () => {
    const r = one([c("commanders_war_fan"), c("pile_of_doubloons"), c("smugglers_commission")]);
    expect(value(r, "Commander's War Fan")).toEqual([210]);
    expect(r.saleTotal).toBe(320);
  });
  it("10b. …and at 7 with a Loot Sack: 470", () => {
    const r = one([c("commanders_war_fan"), c("pile_of_doubloons"), c("smugglers_commission"), c("loot_sack")]);
    expect([value(r, "Commander's War Fan"), value(r, "Smuggler's Commission"), value(r, "Loot Sack")]).toEqual([[140], [60], [70]]);
    expect(value(r, "Pile of Doubloons")).toEqual([50, 50, 50, 50]);
    expect(r.saleTotal).toBe(470);
  });

  it("11. Eclipse Stone on turn 2: 430", () => {
    const r = one([c("eclipse_stone"), c("calendar_stone", { attached: [c("prophetic_scroll")] })]);
    expect(value(r, "Calendar Stone")).toEqual([360]);
    expect(r.saleTotal).toBe(430);
  });
});

describe("Rules Audit decisions and later rulings", () => {
  it("Treasure Maps: none sold before, three together are 40, 80, 120", () => {
    const r = one([c("treasure_map_part"), c("treasure_map_part"), c("treasure_map_part")], {}, 1);
    expect(r.units.map((u) => u.value)).toEqual([40, 80, 120]);
  });
  it("Pile of Doubloons is 4 units with a base value of 10 each", () => {
    const r = one([c("pile_of_doubloons")]);
    expect(r.units.map((u) => u.base)).toEqual([10, 10, 10, 10]);
  });
  it("Victor's Crown compares against every player's sale", () => {
    const r = run([player("A", [c("victors_crown"), c("lyre")]), player("B", [c("ankh")])]).players[0];
    expect(value(r, "Victor's Crown")).toEqual([50]);
  });
  it("Convincing Forgery must copy an artefact in the same sale", () => {
    const r = one([c("convincing_forgery"), c("lyre")]);
    expect(r.prompts.map((p) => p.message).join()).toMatch(/must copy/);
  });
  it("Hungry Idol counts artefacts destroyed by Obsidian Skull", () => {
    const r = one([c("obsidian_skull"), c("hungry_idol")], { kept: [held("lyre"), held("drum")] });
    expect(value(r, "Hungry Idol")).toEqual([150]);
  });
  it("Hungry Idol counts artefacts destroyed earlier this turn", () => {
    expect(value(one([c("hungry_idol")], { destroyedBefore: 2 }), "Hungry Idol")).toEqual([150]);
  });
  it("Obsidian Dagger destroys before Obsidian Skull", () => {
    const keep = held("lyre", "L");
    const r = one([c("obsidian_skull"), c("obsidian_dagger", { uid: "D" })], { kept: [keep, held("drum")], choices: { D: "L" } });
    expect(r.destroyed.map((d) => `${d.by}:${d.name}`)).toEqual(["Obsidian Dagger:Lyre", "Obsidian Skull:Drum"]);
    expect(value(r, "Obsidian Skull")).toEqual([120]); // +20 from the Dagger
  });
  it("Ankh's base value can't be changed by the Serpent Locket", () => {
    const r = one([c("ankh", { attached: [c("serpent_locket", { stored: [c("mummys_mask")] })] })]);
    expect(value(r, "Ankh")).toEqual([80]);
    expect(value(r, "Mummy's Mask")).toEqual([120]);
  });
  it("Ankh's sell value can't be modified, even by Crown of Ra", () => {
    const r = run([player("A", [c("ankh")]), player("B", [c("crown_of_ra")])]).players[0];
    expect(value(r, "Ankh")).toEqual([80]);
  });
  it("only one Crown of Ra doubles", () => {
    const r = run([player("A", [c("crown_of_ra")]), player("B", [c("crown_of_ra")])]).players;
    expect(r.map((p) => p.saleTotal)).toEqual([100, 100]);
  });
  it("Eclipse Stone only switches on its owner's last-turn effects", () => {
    const r = run([player("A", [c("eclipse_stone"), c("calendar_stone")]), player("B", [c("calendar_stone")])], 3).players;
    expect(value(r[0], "Calendar Stone")).toEqual([220]);
    expect(value(r[1], "Calendar Stone")).toEqual([110]);
  });
  it("Sealed Urn pays 300 on an Eclipse turn if it stays in hand", () => {
    const r = one([c("eclipse_stone")], { kept: [held("sealed_urn")] });
    expect(r.gold).toEqual([{ source: "Sealed Urn", amount: 300 }]);
  });
  it("Serpent's Eye caps the sale at 500 without 4 Serpents", () => {
    const r = one([c("serpents_eye"), c("jade_necklace"), c("obsidian_skull"), c("mummys_sarcophagus"), c("mummys_mask")]);
    expect(r.cappedFrom).toBeGreaterThan(500);
    expect(r.saleTotal).toBe(500);
  });
  it("Golden Contract counts each If (Gold Scale has two)", () => {
    // 2 sets of 3, both Ancient Greece: both of Gold Scale's Ifs are met → +30 × 2 from the Contract
    const r = one([c("golden_contract"), c("gold_scale"), c("wine_jug"), c("lyre"), c("flute"), c("drum")]);
    expect(value(r, "Gold Scale")).toEqual([40 + 40 + 60]);
  });
  it("your hand is checked after it's destroyed: Obsidian Skull empties it, so Offering Bowl triples", () => {
    const r = one([c("obsidian_skull"), c("offering_bowl")], { kept: [held("lyre")] });
    expect(value(r, "Offering Bowl")).toEqual([210]);
  });
  it("Temple Bell and Blessing Charm read the hand after the Dagger has destroyed from it", () => {
    const r = one([c("temple_bell"), c("obsidian_dagger", { uid: "D" })], { kept: [held("ankh", "K"), held("lyre")], choices: { D: "K" } });
    expect(value(r, "Temple Bell")).toEqual([60 + 50 + 20]); // Ankh (80) is gone, Lyre (50) is the highest left
  });
  it("Midas's Coin: \"If not\" is a condition too (Golden Contract counts one per other player)", () => {
    const [a] = run([
      player("A", [c("midass_coin"), c("golden_contract")], { gold: 600 }),
      player("B", [], { gold: 900 }),
      player("C", [], { gold: 300 }),
    ]).players;
    // B: less gold → Contract +20; C: not less → Coin +20. Contract: 2 met conditions on the Coin → +60
    expect(value(a, "Midas's Coin")).toEqual([30 + 20 + 60]);
    expect(value(a, "Golden Contract")).toEqual([40 + 20]);
  });
  it("Daruma Doll counts the unmet half of Midas's Coin", () => {
    const [a] = run([player("A", [c("midass_coin"), c("golden_contract"), c("daruma_doll")], { gold: 600 }), player("B", [], { gold: 900 })]).players;
    expect(value(a, "Daruma Doll")).toEqual([20 + 20 + 20]); // +20 Midas (less gold than B), +20 Daruma (1 unmet "If not")
  });
  it("next-turn effects are listed, and do nothing on turn 5", () => {
    expect(one([c("cursed_scepter")]).nextTurn).toHaveLength(1);
    expect(one([c("cursed_scepter")], {}, 5).nextTurn).toHaveLength(0);
  });
});

describe("cards whose text changed", () => {
  it("are not calculated; the player enters the effect by hand", () => {
    const edited = cards.map((x) => (x.id === "cleopatras_jewelry_box" ? { ...x, text: "Triple this.", textHash: "changed" } : x));
    const box = c("cleopatras_jewelry_box", { uid: "box" });
    const before = sell({ turn: 2, players: [player("A", [box])] }, edited).players[0];
    expect(before.saleTotal).toBe(20);
    expect(before.manual).toEqual([{ uid: "box", card: "Cleopatra's Jewelry Box", status: "outdated" }]);
    const after = sell({ turn: 2, players: [player("A", [box], { manual: { box: { mult: 3, note: "Triple this." } } })] }, edited).players[0];
    expect(after.units[0].line).toBe("Base 20, ×3 from Cleopatra's Jewelry Box (entered by hand) = 60");
  });
});
