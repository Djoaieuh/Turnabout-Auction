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
/** A sale node: c("lyre_of_apollo"), c("hollow_statue", { stored: [c("ankh_of_osiris")] }) */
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
  it("selling every card you hold leaves your hand empty (Sacrificial Bowl)", () => {
    const r = one([c("sacrificial_bowl"), c("sun_disk")], { kept: [] });
    expect(value(r, "Sacrificial Bowl")).toEqual([(70 + 20) * 3]);
  });
  it("conditions are checked once the unveiling is over: a hand destroyed On unveiling is empty", () => {
    // 0.2 example: an On unveiling effect destroys the card you kept, so "if your hand is empty" is met
    const r = one([c("obsidian_skull"), c("sacrificial_bowl")], { kept: [held("lyre_of_apollo")] });
    expect(r.destroyed.map((d) => d.name)).toEqual(["Lyre of Apollo"]);
    expect(value(r, "Sacrificial Bowl")).toEqual([210]);
  });
  it("each gain is separate: Cleopatra's Jewelry Box adds 20 per gain, \"again\" included", () => {
    const lyre = c("lyre_of_apollo");
    const r = one([c("cleopatras_jewelry_box", { stored: [lyre, c("golden_scarab")] }), c("cleopatras_crown")]);
    expect(r.units[1].line).toBe("Base 50, +10 from Cleopatra's Crown, +20 from Cleopatra's Jewelry Box = 80");
    expect(value(r, "Golden Scarab")).toEqual([(20 + 10 + 10 + 20 + 20) * 2]); // Egyptian: +10, +10 again → 2 gains
    expect(value(r, "Cleopatra's Jewelry Box")).toEqual([40]); // its own gains don't count: it isn't stored in itself
  });
});

describe("sample sales Joe checked", () => {
  // Joe checked 740 in 0.1 (Map Parts counted up one by one; Smuggler's Account gave +20 to base 30 or less).
  // 0.2: every other Map Piece of the sale counts, and the Forged Royal Seal gives +40 to base 40 or less.
  it("1. Map Pieces count the ones in the same sale, with Royal Doubloons and Bottomless Rum Barrel: 1080", () => {
    const r = one(
      [c("captain_kidds_map_piece"), c("captain_kidds_map_piece"), c("captain_kidds_map_piece"), c("royal_doubloons"), c("forged_royal_seal"), c("bottomless_rum_barrel")],
      { mapPartsSoldBefore: 1 }, 3,
    );
    expect(value(r, "Captain Kidd's Map Piece")).toEqual([220, 220, 220]); // 40 + 3 others × 40 + 40 Seal + 20 Barrel
    expect(value(r, "Royal Doubloons")).toEqual([70, 70, 70, 70]);
    expect(value(r, "Forged Royal Seal")).toEqual([50]);
    expect(value(r, "Bottomless Rum Barrel")).toEqual([90]);
    expect(r.saleTotal).toBe(1080);
  });

  const others = [player("B", [c("forged_royal_seal")]), player("C", [c("royal_doubloons")])];
  it("2a. Victor's Crown is the highest, so it's doubled twice: 230", () => {
    const r = run([player("A", [c("victors_crown"), c("dionysuss_wine_cup")]), ...others]).players[0];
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
    expect(one([c("marble_bust"), c("marble_head"), c("marble_legs"), c("lyre_of_apollo")]).saleTotal).toBe(200);
  });
  // 3c (a Convincing Forgery copying the Marble Head) is gone: the Forgery was removed in 0.3.

  // 0.3: Golden Buddha and Mummy's Sarcophagus are base 250 (were 300), so 4a and 4b are 50 and 100 lower than Joe's checks
  it("4a. Golden Buddha with a Royal Doubloons (4 others): 90", () => {
    const r = one([c("golden_buddha"), c("royal_doubloons")]);
    expect(value(r, "Golden Buddha")).toEqual([50]);
    expect(r.saleTotal).toBe(90);
  });
  it("4b. Smuggling Crate turns off the Statue's and Sarcophagus's effects: 570", () => {
    const r = one([c("hollow_statue", { stored: [c("golden_buddha"), c("mummys_sarcophagus")] }), c("royal_doubloons")]);
    expect(r.saleTotal).toBe(570);
    expect(r.nextTurn).toEqual([]); // no "cannot draw" from a stored Sarcophagus
  });

  it("5. Mummy's Collar counts base values after the Serpent Locket: 600", () => {
    const r = one([
      c("mummys_collar"), c("ankh_of_osiris"),
      c("cursed_scepter", { attached: [c("serpent_locket", { stored: [c("mummys_mask")] })] }),
    ]);
    expect(value(r, "Cursed Scepter")).toEqual([90]);
    expect(value(r, "Mummy's Mask")).toEqual([150]);
    expect(value(r, "Mummy's Collar")).toEqual([240]);
    expect(r.saleTotal).toBe(600);
  });

  // Joe checked this sale in 0.1, when the Lens of Ra was an attachment taking 10 from everyone and the Jewelry Box doubled
  // itself. 0.2: Sun Disk gives every artefact 20 and Egyptian ones another 30; Crown of Ra doubles everything. 0.3: Lens of Ra
  // doubles the lowest base value in each sale (tripled if Egyptian); in A's sale the Lens (20) ties the Jewelry Box (20)
  // and A hasn't chosen, so the Lens triples itself.
  it("6. Sun Disk, Lens of Ra and Crown of Ra across three players", () => {
    const [a, b, cc] = run([
      player("A", [c("sun_disk"), c("lens_of_ra"), c("cleopatras_jewelry_box")]),
      player("B", [c("crown_of_ra"), c("captain_kidds_map_piece")]),
      player("C", [c("dionysuss_wine_cup")]),
    ]).players;
    expect(value(a, "Sun Disk")).toEqual([(50 + 20 + 30) * 2]);
    expect(value(a, "Lens of Ra")).toEqual([(20 + 20 + 30) * 3 * 2]);
    expect(value(a, "Cleopatra's Jewelry Box")).toEqual([140]);
    expect(a.prompts.map((p) => p.uid)).toHaveLength(1); // the tie
    expect(value(b, "Crown of Ra")).toEqual([(50 + 20 + 30) * 2]);
    expect(value(b, "Captain Kidd's Map Piece")).toEqual([(40 + 20) * 2 * 2]);
    expect([a.total, b.total, cc.total]).toEqual([760, 440, (30 + 20) * 2 * 2]);
  });

  it("7. Spear of Mercy pays the player with the least gold once everyone has been paid", () => {
    const [a, b, cc] = run([
      player("A", [c("spear_of_mercy"), c("golden_daruma")], { gold: 900 }),
      player("B", [], { gold: 1200 }),
      player("C", [], { gold: 700 }),
    ], 4).players;
    expect(a.total).toBe(260); // 0.3: Spear of Mercy base 80 (was 100)
    expect(b.total).toBe(0);
    expect(cc.gold).toEqual([{ source: "Spear of Mercy (A)", amount: 240, afterSale: true }]);
  });

  const olympic = (first: SaleNode) => {
    const sandals = c("hermess_sandals");
    return run([
      player("A", [first, c("champions_chariot"), c("torch_of_olympia"), sandals], { firstTrade: true }),
      player("B", [c("lyre_of_apollo"), c("pans_flute"), c("satyrs_drum"), c("marble_bust"), c("marble_head"), c("marble_legs")]),
    ], 3).players[0];
  };
  it("8a. Tablet of the Oracle: 310", () => {
    const r = olympic(c("tablet_of_the_oracle"));
    expect([value(r, "Champion's Chariot"), value(r, "Torch of Olympia"), value(r, "Hermes's Sandals")]).toEqual([[100], [100], [70]]);
    expect(r.saleTotal).toBe(310);
  });
  it("8b. Golden Daruma: 310", () => {
    const r = olympic(c("golden_daruma"));
    expect([value(r, "Golden Daruma"), value(r, "Champion's Chariot"), value(r, "Torch of Olympia"), value(r, "Hermes's Sandals")]).toEqual([[40], [90], [120], [60]]);
    expect(r.saleTotal).toBe(310);
  });

  it("9. Obsidian Skull destroys the hand (Pile = 4), Heart of Obsidian pays out: 530", () => {
    const r = one([c("obsidian_skull"), c("devouring_idol")], { kept: [held("royal_doubloons"), held("ankh_of_osiris"), held("heart_of_obsidian")] });
    expect(r.destroyed.reduce((s, d) => s + d.count, 0)).toBe(6);
    expect(value(r, "Obsidian Skull")).toEqual([140]);
    expect(value(r, "Devouring Idol")).toEqual([390]);
    expect(r.saleTotal).toBe(530);
  });

  it("10a. Commander's War Fan at 6 artefacts: 320", () => {
    const r = one([c("commanders_war_fan"), c("royal_doubloons"), c("smugglers_secret_map")]);
    expect(value(r, "Commander's War Fan")).toEqual([210]);
    expect(r.saleTotal).toBe(320);
  });
  // 0.3: at 7 or more the Fan gains nothing itself; only the other artefacts gain 10 each
  it("10b. …and at 7 with a Bottomless Rum Barrel: 410", () => {
    const r = one([c("commanders_war_fan"), c("royal_doubloons"), c("smugglers_secret_map"), c("bottomless_rum_barrel")]);
    expect([value(r, "Commander's War Fan"), value(r, "Smuggler's Secret Map"), value(r, "Bottomless Rum Barrel")]).toEqual([[80], [60], [70]]);
    expect(value(r, "Royal Doubloons")).toEqual([50, 50, 50, 50]);
    expect(r.saleTotal).toBe(410);
  });

  it("11. Eclipse Stone on turn 2: 430", () => {
    const r = one([c("eclipse_stone"), c("calendar_stone", { attached: [c("prophetic_scroll")] })]);
    expect(value(r, "Calendar Stone")).toEqual([360]);
    expect(r.saleTotal).toBe(430);
  });
});

describe("Rules Audit decisions and later rulings", () => {
  it("Map Pieces: none sold before, three together are 120 each (the others in this sale count)", () => {
    const r = one([c("captain_kidds_map_piece"), c("captain_kidds_map_piece"), c("captain_kidds_map_piece")], {}, 1);
    expect(r.units.map((u) => u.value)).toEqual([120, 120, 120]);
  });
  it("Royal Doubloons is 4 units with a base value of 10 each", () => {
    const r = one([c("royal_doubloons")]);
    expect(r.units.map((u) => u.base)).toEqual([10, 10, 10, 10]);
  });
  it("Victor's Crown compares against every player's sale", () => {
    const r = run([player("A", [c("victors_crown"), c("lyre_of_apollo")]), player("B", [c("ankh_of_osiris")])]).players[0];
    expect(value(r, "Victor's Crown")).toEqual([50]);
  });
  it("Devouring Idol counts artefacts destroyed by Obsidian Skull", () => {
    const r = one([c("obsidian_skull"), c("devouring_idol")], { kept: [held("lyre_of_apollo"), held("satyrs_drum")] });
    expect(value(r, "Devouring Idol")).toEqual([150]);
  });
  it("Devouring Idol counts artefacts destroyed earlier this turn", () => {
    expect(value(one([c("devouring_idol")], { destroyedBefore: 2 }), "Devouring Idol")).toEqual([150]);
  });
  it("the Obsidian Dagger's artefact isn't in the hand the Obsidian Skull destroys", () => {
    const keep = held("lyre_of_apollo", "L");
    const r = one([c("obsidian_skull"), c("obsidian_dagger", { uid: "D" })], { kept: [keep, held("satyrs_drum")], choices: { D: "L" } });
    expect(r.destroyed.map((d) => `${d.by}:${d.name}`).sort()).toEqual(["Obsidian Dagger:Lyre of Apollo", "Obsidian Skull:Satyr's Drum"]);
    expect(value(r, "Obsidian Skull")).toEqual([120]); // +20 from the Dagger
  });
  it("Ankh's base value can't be changed by the Serpent Locket", () => {
    const r = one([c("ankh_of_osiris", { attached: [c("serpent_locket", { stored: [c("mummys_mask")] })] })]);
    expect(value(r, "Ankh of Osiris")).toEqual([80]);
    expect(value(r, "Mummy's Mask")).toEqual([120]);
  });
  it("Ankh's sell value can't be modified, even by Crown of Ra", () => {
    const r = run([player("A", [c("ankh_of_osiris")]), player("B", [c("crown_of_ra")])]).players[0];
    expect(value(r, "Ankh of Osiris")).toEqual([80]);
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
  it("Emperor's Sealed Urn pays 300 on an Eclipse turn if it stays in hand", () => {
    const r = one([c("eclipse_stone")], { kept: [held("emperors_sealed_urn")] });
    expect(r.gold).toEqual([{ source: "Emperor's Sealed Urn", amount: 300, afterSale: true }]);
  });
  it("Serpent's Eye caps the sale at 500 without 4 Serpents", () => {
    const r = one([c("serpents_eye"), c("necklace_of_quetzalcoatl"), c("obsidian_skull"), c("mummys_sarcophagus"), c("mummys_mask")]);
    expect(r.cappedFrom).toBeGreaterThan(500);
    expect(r.saleTotal).toBe(500);
  });
  it("Tablet of the Oracle counts each If (Scales of Themis has two)", () => {
    // 2 sets of 3, both Ancient Greece: both of Scales of Themis's Ifs are met → +30 × 2 from the Contract (0.3: Scales gives 30 + 30)
    const r = one([c("tablet_of_the_oracle"), c("scales_of_themis"), c("dionysuss_wine_cup"), c("lyre_of_apollo"), c("pans_flute"), c("satyrs_drum")]);
    expect(value(r, "Scales of Themis")).toEqual([40 + 30 + 30 + 60]);
  });
  it("your hand is checked after it's destroyed: Obsidian Skull empties it, so Sacrificial Bowl triples", () => {
    const r = one([c("obsidian_skull"), c("sacrificial_bowl")], { kept: [held("lyre_of_apollo")] });
    expect(value(r, "Sacrificial Bowl")).toEqual([210]);
  });
  it("Temple Bell and Blessing Charm read the hand after the Dagger has destroyed from it", () => {
    const r = one([c("temple_bell"), c("obsidian_dagger", { uid: "D" })], { kept: [held("ankh_of_osiris", "K"), held("lyre_of_apollo")], choices: { D: "K" } });
    expect(value(r, "Temple Bell")).toEqual([60 + 25 + 20]); // Ankh (80) is gone, Lyre (50) is the highest left: half is 25
  });
  it("Midas's Coin: \"If not\" is a condition too (Tablet of the Oracle counts one per other player)", () => {
    const [a] = run([
      player("A", [c("midass_coin"), c("tablet_of_the_oracle")], { gold: 600 }),
      player("B", [], { gold: 900 }),
      player("C", [], { gold: 300 }),
    ]).players;
    // B: less gold → Contract +20; C: not less → Coin +20. Contract: 2 met conditions on the Coin → +60
    expect(value(a, "Midas's Coin")).toEqual([30 + 20 + 60]);
    expect(value(a, "Tablet of the Oracle")).toEqual([40 + 20]);
  });
  it("Golden Daruma counts the unmet half of Midas's Coin", () => {
    const [a] = run([player("A", [c("midass_coin"), c("tablet_of_the_oracle"), c("golden_daruma")], { gold: 600 }), player("B", [], { gold: 900 })]).players;
    expect(value(a, "Golden Daruma")).toEqual([20 + 20 + 20]); // +20 Midas (less gold than B), +20 Daruma (1 unmet "If not")
  });
  it("next-turn effects are listed, and do nothing on turn 5", () => {
    expect(one([c("cursed_scepter")]).nextTurn).toHaveLength(1);
    expect(one([c("cursed_scepter")], {}, 5).nextTurn).toHaveLength(0);
  });
});

describe("0.2", () => {
  it("Golden Scarab doubles itself (0.3; tripled in 0.2)", () => {
    expect(one([c("golden_scarab")]).saleTotal).toBe(40);
  });
  it("Forged Royal Seal: your other artefacts with base value 40 or less gain 40", () => {
    const r = one([c("forged_royal_seal"), c("captain_kidds_map_piece"), c("sealed_treasure_chest")]);
    expect([value(r, "Captain Kidd's Map Piece"), value(r, "Sealed Treasure Chest"), value(r, "Forged Royal Seal")]).toEqual([[80], [80], [30]]);
  });
  it("Lens of Ra: lowest base value in every sale (0.3), tripled if Egyptian; a tie is the owner's choice", () => {
    const m1 = c("marble_bust", { uid: "m1" }), m2 = c("marble_head", { uid: "m2" });
    const res = run([
      player("A", [c("lens_of_ra", { uid: "lens" }), c("mummys_mask")]),
      player("B", [m1, m2]),
    ]).players;
    expect([value(res[0], "Lens of Ra"), value(res[0], "Mummy's Mask")]).toEqual([[60], [120]]); // the Lens (20) is the lowest; Egyptian: ×3
    expect(res[1].units.map((u) => u.value)).toEqual([100, 50]); // tie: the first, until B chooses
    expect(res[1].prompts.map((p) => p.uid)).toEqual(["lens:lens"]);
    const chosen = run([player("A", [c("lens_of_ra", { uid: "lens" })]), player("B", [m1, m2], { choices: { "lens:lens": "m2" } })]).players[1];
    expect(chosen.units.map((u) => u.value)).toEqual([50, 100]);
    expect(chosen.prompts).toEqual([]);
  });
  it("two Lenses of Ra each double", () => {
    const r = one([c("lens_of_ra"), c("lens_of_ra"), c("royal_doubloons")]); // a Doubloon unit (10) is the lowest
    expect(value(r, "Royal Doubloons")).toEqual([40, 10, 10, 10]);
  });
  it("Eye of Ra goes first: every player destroys one sold artefact for 2× its base value, and it's no longer sold", () => {
    const eye = c("eye_of_ra", { uid: "eye" });
    const [a, b] = run([
      player("A", [eye, c("obsidian_skull")], { kept: [held("lyre_of_apollo")], choices: { "eye:eye": "eye" } }),
      player("B", [c("mummys_collar"), c("pans_flute")]),
    ]).players;
    expect(a.units.map((u) => u.name)).toEqual(["Obsidian Skull"]);
    expect(a.gold).toEqual([{ source: "Eye of Ra (Eye of Ra destroyed)", amount: 80 }]);
    expect(a.destroyed.map((d) => d.name)).toEqual(["Eye of Ra", "Lyre of Apollo"]); // then the Skull destroys the hand
    expect(b.units.map((u) => u.name)).toEqual(["Mummy's Collar"]); // B didn't choose: their lowest base value goes
    expect(b.gold).toEqual([{ source: "Eye of Ra (Pan's Flute destroyed)", amount: 100 }]);
  });
  it("Eye of Ra: a destroyed Obsidian Skull doesn't destroy the hand, and the Devouring Idol counts what the Eye destroyed", () => {
    const skull = c("obsidian_skull", { uid: "skull" });
    const r = one([c("eye_of_ra", { uid: "eye" }), skull, c("devouring_idol")], { kept: [held("lyre_of_apollo")], choices: { "eye:eye": "skull" } });
    expect(r.destroyed.map((d) => d.name)).toEqual(["Obsidian Skull"]);
    expect(value(r, "Devouring Idol")).toEqual([100]);
    expect(r.gold[0].amount).toBe(200);
  });
  it("Serpent's Eye caps only the sale: gold from the Eye of Ra isn't capped", () => {
    const r = one([c("serpents_eye"), c("eye_of_ra", { uid: "eye" }), c("mummys_sarcophagus", { uid: "s" }), c("mummys_sarcophagus"), c("mummys_sarcophagus")], { choices: { "eye:eye": "s" } });
    expect(r.saleTotal).toBe(500);
    expect(r.total).toBe(500 + 500); // 2 × the Sarcophagus's base value (250 since 0.3)
  });
  it("Obsidian Dagger is optional; the artefact it sets aside is destroyed during the sale", () => {
    expect(one([c("obsidian_dagger")], { kept: [held("lyre_of_apollo")] }).saleTotal).toBe(30);
    const r = one([c("obsidian_dagger", { uid: "D" }), c("devouring_idol")], { kept: [held("lyre_of_apollo", "L")], choices: { D: "L" } });
    expect(r.destroyed).toEqual([{ uid: "L", name: "Lyre of Apollo", from: "setAside", by: "Obsidian Dagger", count: 1 }]);
    expect([value(r, "Obsidian Dagger"), value(r, "Devouring Idol")]).toEqual([[50], [50 + 50 + 20]]);
  });
  it("a set-aside artefact has left your hand (Sacrificial Bowl)", () => {
    const r = one([c("obsidian_dagger", { uid: "D" }), c("sacrificial_bowl")], { kept: [held("lyre_of_apollo", "L")], choices: { D: "L" } });
    expect(value(r, "Sacrificial Bowl")).toEqual([(70 + 20) * 3]);
  });
  it("Heart of Obsidian set aside by the Dagger counts as destroyed by you", () => {
    const r = one([c("obsidian_dagger", { uid: "D" })], { kept: [held("heart_of_obsidian", "H")], choices: { D: "H" } });
    expect(value(r, "Obsidian Dagger")).toEqual([30 + 20 + 40]);
  });
  it("Torch of the Last Day: on the last turn, up to 3 from your hand, +50 each; otherwise nothing", () => {
    const kept = [held("lyre_of_apollo", "a"), held("pans_flute", "b"), held("satyrs_drum", "c"), held("marble_bust", "d")];
    const last = one([c("torch_of_the_last_day", { uid: "T" })], { kept, choices: { T: ["a", "b", "c", "d"] } }, 5);
    expect(last.destroyed.map((d) => d.uid)).toEqual(["a", "b", "c"]);
    expect(last.saleTotal).toBe(50 + 150);
    const early = one([c("torch_of_the_last_day", { uid: "T" })], { kept, choices: { T: ["a"] } }, 3);
    expect([early.destroyed, early.saleTotal]).toEqual([[], 50]);
    const eclipse = one([c("torch_of_the_last_day", { uid: "T" }), c("eclipse_stone")], { kept, choices: { T: ["a"] } }, 3);
    expect(eclipse.destroyed.map((d) => d.uid)).toEqual(["a"]);
  });
  it("Yin-Yang Medallion swaps the base values of 2 artefacts you are selling", () => {
    const r = one([c("yin_yang_medallion", { uid: "Y" }), c("golden_buddha", { uid: "B" }), c("golden_scarab", { uid: "S" })], { choices: { Y: ["B", "S"] } });
    expect(value(r, "Golden Scarab")).toEqual([500]); // base 250 (the Buddha's), doubled
    expect(value(r, "Golden Buddha")).toEqual([0]); // 20 − 2 × 50
  });
  it("the Yin-Yang swap happens before unveiling, so the Eye of Ra pays on the swapped base value", () => {
    const r = one([c("yin_yang_medallion", { uid: "Y" }), c("golden_buddha", { uid: "B" }), c("golden_scarab", { uid: "S" }), c("eye_of_ra", { uid: "E" })],
      { choices: { Y: ["B", "S"], "eye:E": "B" } });
    expect(r.gold[0].amount).toBe(40); // the Buddha's base value is 20 by then
    expect(value(r, "Golden Scarab")).toEqual([500]);
  });
  it("Eye of Ra destroys the Obsidian Dagger: its set-aside artefact isn't destroyed and goes back to the hand", () => {
    const r = one([c("obsidian_dagger", { uid: "D" }), c("eye_of_ra", { uid: "E" }), c("sacrificial_bowl")],
      { kept: [held("lyre_of_apollo", "L")], choices: { D: "L", "eye:E": "D" } });
    expect(r.destroyed.map((d) => d.name)).toEqual(["Obsidian Dagger"]);
    expect(value(r, "Sacrificial Bowl")).toEqual([70]); // the Lyre is back in the hand, and no +20
  });
  it("…and an Obsidian Skull then destroys it with the rest of the hand", () => {
    const r = one([c("obsidian_dagger", { uid: "D" }), c("eye_of_ra", { uid: "E" }), c("obsidian_skull")],
      { kept: [held("lyre_of_apollo", "L")], choices: { D: "L", "eye:E": "D" } });
    expect(r.destroyed.map((d) => `${d.by}:${d.name}`)).toEqual(["Eye of Ra:Obsidian Dagger", "Obsidian Skull:Lyre of Apollo"]);
  });
  it("\"X more\" is a separate gain too: the Jewelry Box reacts to both (Smuggler's Secret Map)", () => {
    const r = one([c("cleopatras_jewelry_box", { stored: [c("lyre_of_apollo")] }), c("smugglers_secret_map")]);
    expect(value(r, "Lyre of Apollo")).toEqual([50 + 10 + 20 + 20 + 20]);
  });
  it("two Eyes of Ra both trigger, even when one destroys the other", () => {
    const r = one([c("eye_of_ra", { uid: "E1" }), c("eye_of_ra", { uid: "E2" }), c("marble_bust", { uid: "M" })], { choices: { "eye:E1": "E2", "eye:E2": "M" } });
    expect(r.destroyed.map((d) => d.name)).toEqual(["Eye of Ra", "Marble Bust"]);
    expect(r.gold.map((g) => g.amount)).toEqual([80, 100]);
  });
  it("Spear of Mercy reads gold once everyone is paid, before any After the sale effect (two Spears pay the same player)", () => {
    const [a, b] = run([player("A", [c("spear_of_mercy"), c("spear_of_mercy")], { gold: 600 }), player("B", [], { gold: 1000 })]).players;
    expect(a.saleTotal).toBe(480); // A has 1080 after the sale, B 1000
    expect(b.gold.map((g) => g.amount)).toEqual([240, 240]);
  });
  it("Cleopatra's Mirror and Pearls give Egyptian artefacts the bonus again", () => {
    const r = one([c("cleopatras_mirror"), c("cleopatras_mirror"), c("cleopatras_pearls", { uid: "P" })], { choices: { P: "P" } });
    expect(value(r, "Cleopatra's Mirror")).toEqual([130, 130]); // 50 + (20 + 20 again) from each of the 2 Mirrors
    expect(value(r, "Cleopatra's Pearls")).toEqual([40]); // 20 + 10 + 10
  });
  it("Spear of Mercy: least gold after everyone has been paid, not before", () => {
    const [a, b] = run([player("A", [c("spear_of_mercy")], { gold: 500 }), player("B", [], { gold: 700 })]).players;
    expect(a.total).toBe(240);
    expect(b.gold).toEqual([{ source: "Spear of Mercy (A)", amount: 240, afterSale: true }]);
  });
  it("Golden Daruma counts each artefact with an unmet condition once (0.3)", () => {
    // Midas's Coin with two other players: one "If" per player is unmet (2 in all), but the Coin is 1 artefact → +20
    const [a] = run([player("A", [c("midass_coin"), c("golden_daruma")], { gold: 600 }), player("B", [], { gold: 900 }), player("C", [], { gold: 300 })]).players;
    expect(value(a, "Golden Daruma")).toEqual([20 + 20 + 20]); // +20 Midas (less gold than B), +20 Daruma
  });
  it("Necklace of Quetzalcoatl destroys 2 at the end of next turn's draw phase", () => {
    expect(one([c("necklace_of_quetzalcoatl")]).nextTurn[0].draw).toEqual([{ player: "A", destroy: 2 }]);
  });
  it("your own On unveiling effects happen in the order you chose", () => {
    const r = one([c("obsidian_skull", { uid: "s1" }), c("obsidian_skull", { uid: "s2" })], { kept: [held("lyre_of_apollo")], choices: { unveilOrder: ["s2", "s1"] } });
    expect(r.destroyed).toHaveLength(1);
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
