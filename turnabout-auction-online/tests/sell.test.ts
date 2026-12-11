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
      player("B", [c("crown_of_ra"), c("captain_kidds_lost_treasure")]),
      player("C", [c("dionysuss_wine_cup")]),
    ]).players;
    // 0.4: the Lens doubles the *other* artefact with the lowest base value: A's Jewelry Box (20), Egyptian so ×3
    expect(value(a, "Sun Disk")).toEqual([(50 + 20 + 30) * 2]);
    expect(value(a, "Lens of Ra")).toEqual([(60 + 20 + 30) * 2]);
    expect(value(a, "Cleopatra's Jewelry Box")).toEqual([(20 + 20 + 30) * 3 * 2]);
    expect(a.prompts).toEqual([]);
    expect(value(b, "Crown of Ra")).toEqual([(50 + 20 + 30) * 2]);
    expect(value(b, "Captain Kidd's Lost Treasure")).toEqual([(40 + 20) * 2 * 2]);
    expect([a.total, b.total, cc.total]).toEqual([200 + 220 + 420, 200 + 240, (30 + 20) * 2 * 2]);
  });

  it("7. Spear of Mercy pays the player with the least gold once everyone has been paid", () => {
    const [a, b, cc] = run([
      player("A", [c("spear_of_mercy"), c("lyre_of_apollo")], { gold: 900 }),
      player("B", [], { gold: 1200 }),
      player("C", [], { gold: 700 }),
    ], 4).players;
    expect(a.total).toBe(240 + 50); // 0.3: Spear of Mercy base 80 (was 100)
    expect(b.total).toBe(0);
    expect(cc.gold).toEqual([{ source: "Spear of Mercy (A)", amount: 240, afterSale: true, priority: -2 }]);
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

  // 0.4: the Skull destroys the hand *after the sale* (Priority −2): too late for the Devouring Idol and the Heart of Obsidian.
  it("9. Obsidian Skull destroys the hand after the sale: the Devouring Idol and the Heart don't count it", () => {
    const r = one([c("obsidian_skull"), c("devouring_idol")], { kept: [held("royal_doubloons"), held("ankh_of_osiris"), held("heart_of_obsidian")] });
    expect(r.destroyed.map((d) => d.from)).toEqual(["afterSale", "afterSale", "afterSale"]);
    expect(value(r, "Obsidian Skull")).toEqual([100]);
    expect(value(r, "Devouring Idol")).toEqual([50]);
    expect(r.saleTotal).toBe(150);
  });

  // 0.3: at 7 or more the Fan gains nothing itself; only the other artefacts gain 10 each

  it("11. Eclipse Stone on turn 2: 430", () => {
    const r = one([c("eclipse_stone"), c("calendar_stone", { attached: [c("prophetic_scroll")] })]);
    expect(value(r, "Calendar Stone")).toEqual([360]);
    expect(r.saleTotal).toBe(430);
  });
});

describe("Rules Audit decisions and later rulings", () => {
  it("Royal Doubloons is 4 units with a base value of 10 each", () => {
    const r = one([c("royal_doubloons")]);
    expect(r.units.map((u) => u.base)).toEqual([10, 10, 10, 10]);
  });
  it("Victor's Crown compares against every player's sale", () => {
    const r = run([player("A", [c("victors_crown"), c("lyre_of_apollo")]), player("B", [c("ankh_of_osiris")])]).players[0];
    expect(value(r, "Victor's Crown")).toEqual([50]);
  });
  it("Devouring Idol counts artefacts destroyed by a priority action (Sacrificial Bowl), not by the Obsidian Skull", () => {
    const r = one([c("sacrificial_bowl", { uid: "B" }), c("devouring_idol")], { kept: [held("lyre_of_apollo", "L"), held("satyrs_drum", "S")], choices: { B: ["L", "S"] } });
    expect(value(r, "Devouring Idol")).toEqual([150]);
  });
  it("Devouring Idol counts artefacts destroyed earlier this turn", () => {
    expect(value(one([c("devouring_idol")], { destroyedBefore: 2 }), "Devouring Idol")).toEqual([150]);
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
    expect(r.gold).toEqual([{ source: "Emperor's Sealed Urn", amount: 300, afterSale: true, priority: -1 }]);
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
  it("next-turn effects are listed, and do nothing on turn 5", () => {
    expect(one([c("cursed_scepter")]).nextTurn).toHaveLength(1);
    expect(one([c("cursed_scepter")], {}, 5).nextTurn).toHaveLength(0);
  });
});

describe("0.2", () => {
  it("Golden Scarab doubles itself (0.3; tripled in 0.2)", () => {
    expect(one([c("golden_scarab")]).saleTotal).toBe(40);
  });
  it("Forged Royal Seal: your other artefacts with base value 40 or less gain 30 (0.4)", () => {
    const r = one([c("forged_royal_seal"), c("captain_kidds_lost_treasure"), c("hollow_statue")]);
    expect([value(r, "Captain Kidd's Lost Treasure"), value(r, "Hollow Statue"), value(r, "Forged Royal Seal")]).toEqual([[70], [60], [30]]);
  });
  it("Lens of Ra: the other lowest base value in every sale (0.4), tripled if Egyptian; a tie is the owner's choice", () => {
    const m1 = c("marble_bust", { uid: "m1" }), m2 = c("marble_head", { uid: "m2" });
    const res = run([
      player("A", [c("lens_of_ra", { uid: "lens" }), c("mummys_mask")]),
      player("B", [m1, m2]),
    ]).players;
    expect([value(res[0], "Lens of Ra"), value(res[0], "Mummy's Mask")]).toEqual([[60], [360]]); // never itself; the Mask is Egyptian: ×3
    expect(res[1].units.map((u) => u.value)).toEqual([100, 50]); // tie: the first, until B chooses
    expect(res[1].prompts.map((p) => p.uid)).toEqual(["lens:lens"]);
    const chosen = run([player("A", [c("lens_of_ra", { uid: "lens" })]), player("B", [m1, m2], { choices: { "lens:lens": "m2" } })]).players;
    expect(chosen[1].units.map((u) => u.value)).toEqual([50, 100]);
    expect(chosen[1].prompts).toEqual([]);
    expect(value(chosen[0], "Lens of Ra")).toEqual([60]); // alone in its sale: nothing to double
  });
  it("two Lenses of Ra each double", () => {
    const r = one([c("lens_of_ra"), c("lens_of_ra"), c("royal_doubloons")]); // a Doubloon unit (10) is the lowest
    expect(value(r, "Royal Doubloons")).toEqual([40, 10, 10, 10]);
  });
  it("Eye of Ra (Priority +3): every player destroys one sold artefact for 2× its base value, and it's no longer sold", () => {
    const eye = c("eye_of_ra", { uid: "eye" });
    const [a, b] = run([
      player("A", [eye, c("obsidian_skull")], { kept: [held("lyre_of_apollo")], choices: { "eye:eye": "eye" } }),
      player("B", [c("mummys_collar"), c("pans_flute")]),
    ]).players;
    expect(a.units.map((u) => u.name)).toEqual(["Obsidian Skull"]);
    expect(a.gold).toEqual([{ source: "Eye of Ra (Eye of Ra destroyed)", amount: 80 }]);
    expect(a.destroyed.map((d) => `${d.name}:${d.from}`)).toEqual(["Eye of Ra:sale", "Lyre of Apollo:afterSale"]); // the Skull, after the sale
    expect(b.units.map((u) => u.name)).toEqual(["Mummy's Collar"]); // B didn't choose: their lowest base value goes
    expect(b.gold).toEqual([{ source: "Eye of Ra (Pan's Flute destroyed)", amount: 100 }]);
    expect(b.actions.map((x) => [x.key, x.done])).toEqual([["eye:eye", false]]);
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
  it("Yin-Yang Medallion swaps the base values of 2 artefacts you are selling", () => {
    const r = one([c("yin_yang_medallion", { uid: "Y" }), c("golden_buddha", { uid: "B" }), c("golden_scarab", { uid: "S" })], { choices: { Y: ["B", "S"] } });
    expect(value(r, "Golden Scarab")).toEqual([500]); // base 250 (the Buddha's), doubled
    expect(value(r, "Golden Buddha")).toEqual([20]);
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
    expect(b.gold).toEqual([{ source: "Spear of Mercy (A)", amount: 240, afterSale: true, priority: -2 }]);
  });
  it("Necklace of Quetzalcoatl destroys 2 at the end of next turn's draw phase", () => {
    expect(one([c("necklace_of_quetzalcoatl")]).nextTurn[0].draw).toEqual([{ player: "A", destroy: 2 }]);
  });
});

describe("0.4", () => {
  it("Captain Kidd's Lost Treasure: +40 for every Lost Treasure destroyed with its ability so far", () => {
    expect(run([player("A", [c("captain_kidds_lost_treasure")])], 3, { lostTreasures: 3 }).players[0].saleTotal).toBe(40 + 120);
  });
  it("Captain's Ledger: +50 per player traded with (was Company Ledger)", () => {
    expect(one([c("captains_ledger")], { tradedWith: ["B", "C"] }).saleTotal).toBe(150);
  });
  it("Golden Ship's Wheel: +20 per other artefact, +40 if it isn't Pirate (Royal Doubloons is 4)", () => {
    const r = one([c("golden_ships_wheel"), c("royal_doubloons"), c("lyre_of_apollo")]);
    expect(value(r, "Golden Ship's Wheel")).toEqual([30 + 4 * 20 + 40]);
  });
  it("Seven Seas Globe: +50 per Era other than Pirate, and +20 to your artefacts from each", () => {
    const r = one([c("seven_seas_globe"), c("lyre_of_apollo"), c("mummys_mask"), c("bottomless_rum_barrel")]);
    expect([value(r, "Seven Seas Globe"), value(r, "Lyre of Apollo"), value(r, "Mummy's Mask"), value(r, "Bottomless Rum Barrel")]).toEqual([[140], [70], [140], [30]]);
  });
  it("Imperial War Wagon: what's inside also counts as Feudal Japan (Samurai Clan Banner, Golden Lotus, Seven Seas Globe)", () => {
    const banner = one([c("imperial_war_wagon", { stored: [c("mummys_mask")] }), c("samurai_clan_banner")]);
    expect(value(banner, "Samurai Clan Banner")).toEqual([50 + 30 + 30]); // the Wagon and the Mask in it
    expect(value(one([c("golden_lotus"), c("imperial_war_wagon", { stored: [c("lyre_of_apollo")] })]), "Golden Lotus")).toEqual([120]);
    const globe = one([c("seven_seas_globe"), c("imperial_war_wagon", { stored: [c("mummys_mask")] })]);
    expect(value(globe, "Seven Seas Globe")).toEqual([40 + 50 + 50]); // Egyptian and Feudal Japan
    expect(value(globe, "Mummy's Mask")).toEqual([120 + 20 + 20]); // gains for both Eras
  });
  it("Warlord's Golden Helmet: more than half Feudal Japan, everyone +20 and the others +20 more", () => {
    const r = one([c("warlords_golden_helmet"), c("shinobi_mask"), c("lyre_of_apollo")]);
    expect([value(r, "Warlord's Golden Helmet"), value(r, "Shinobi Mask"), value(r, "Lyre of Apollo")]).toEqual([[60], [80], [90]]);
    expect(one([c("warlords_golden_helmet"), c("lyre_of_apollo"), c("pans_flute")]).saleTotal).toBe(40 + 50 + 50); // 1 of 3
  });
  it("Samurai Clan Banner: +30 per other Feudal Japan artefact", () => {
    expect(value(one([c("samurai_clan_banner"), c("shinobi_mask"), c("lyre_of_apollo")]), "Samurai Clan Banner")).toEqual([80]);
  });
  it("Samurai Family Crest: +20 to what it's attached to, ×2 if that's the only one from its Set", () => {
    const alone = one([c("lyre_of_apollo", { attached: [c("samurai_family_crest")] })]);
    expect([value(alone, "Lyre of Apollo"), value(alone, "Samurai Family Crest")]).toEqual([[140], [20]]);
    const notAlone = one([c("shinobi_mask", { attached: [c("samurai_family_crest")] }), c("secret_scroll")]);
    expect(value(notAlone, "Shinobi Mask")).toEqual([80]);
  });
  it("Golden Lotus: doubled when everything sold is Feudal Japan", () => {
    expect(value(one([c("golden_lotus"), c("shinobi_mask")]), "Golden Lotus")).toEqual([120]);
    expect(value(one([c("golden_lotus"), c("lyre_of_apollo")]), "Golden Lotus")).toEqual([60]);
  });
  it("Golden Buddha: ×0 when its seller drew it this turn", () => {
    const b = c("golden_buddha", { uid: "B" });
    expect(one([b], { state: { B: { drawnThisTurn: true } } }).saleTotal).toBe(0);
    expect(one([b], { state: { B: { obtainedThisTurn: true, obtainedByTrade: true } } }).saleTotal).toBe(250);
  });
  it("Pot of Moderation: 210, −70 for every Set in the sale, stored and attached ones too", () => {
    expect(one([c("pot_of_moderation")]).saleTotal).toBe(140);
    expect(value(one([c("pot_of_moderation"), c("hollow_statue", { stored: [c("lyre_of_apollo")] })]), "Pot of Moderation")).toEqual([0]);
  });
  it("Sacrificial Bowl (Priority +1): up to 2 from the hand, +30 each, ×2 if both from the same Set", () => {
    const kept = [held("lyre_of_apollo", "L"), held("pans_flute", "P"), held("shinobi_mask", "S")];
    const bowl = (pick: string[]) => value(one([c("sacrificial_bowl", { uid: "B" })], { kept, choices: { B: pick } }), "Sacrificial Bowl")[0];
    expect([bowl(["L", "P"]), bowl(["L", "S"]), bowl(["L"]), bowl([])]).toEqual([(30 + 60) * 2, 90, 60, 30]);
    const r = one([c("sacrificial_bowl", { uid: "B" })], { kept });
    expect(r.actions).toEqual([{ key: "B", uid: "B", card: "sacrificial_bowl", owner: "A", priority: 1, kind: "bowl", done: false }]);
    expect(one([c("sacrificial_bowl", { uid: "B" })], { kept: [] }).actions).toEqual([]); // nothing in hand: nothing to do
  });
  it("Sacred Prayer Beads (Priority +1): an artefact from the hand goes back into the deck; the attached one gains its base value", () => {
    const r = one([c("shinobi_mask", { attached: [c("sacred_prayer_beads", { uid: "PB" })] })],
      { kept: [held("mummys_sarcophagus", "X")], choices: { PB: { uid: "X", card: "mummys_sarcophagus" } } });
    expect(value(r, "Shinobi Mask")).toEqual([60 + 250]);
    expect(r.destroyed).toEqual([]); // shuffled back, not destroyed
  });
  it("Torch of the Last Day (Priority +2): on the last turn, destroy any of the 3 it drew, +40 each", () => {
    const kept = [held("lyre_of_apollo", "a"), held("pans_flute", "b"), held("satyrs_drum", "c"), held("marble_bust", "d")];
    const last = one([c("torch_of_the_last_day", { uid: "T" })], { kept, choices: { T: { drew: ["a", "b", "c"], destroy: ["a", "b", "d"] } } }, 5);
    expect(last.destroyed.map((d) => d.uid)).toEqual(["a", "b"]); // d wasn't drawn by the Torch
    expect(last.saleTotal).toBe(50 + 80);
    expect(last.actions.map((x) => x.kind)).toEqual(["torch"]);
    const early = one([c("torch_of_the_last_day", { uid: "T" })], { kept }, 3);
    expect([early.actions, early.saleTotal]).toEqual([[], 50]);
    const eclipse = one([c("torch_of_the_last_day", { uid: "T" }), c("eclipse_stone")], { kept, choices: { T: { drew: ["a"], destroy: ["a"] } } }, 3);
    expect(eclipse.destroyed.map((d) => d.uid)).toEqual(["a"]);
  });
  it("priority order: the Eye of Ra (+3) goes before the Yin-Yang Medallion (+1), so it pays on the base value before the swap", () => {
    const r = one([c("yin_yang_medallion", { uid: "Y" }), c("golden_buddha", { uid: "B" }), c("golden_scarab", { uid: "S" }), c("eye_of_ra", { uid: "E" })],
      { choices: { Y: ["B", "S"], "eye:E": "B" } });
    expect(r.gold[0].amount).toBe(500); // the Buddha's own 250
    expect(value(r, "Golden Scarab")).toEqual([40]); // the Buddha was gone, so nothing to swap with
    expect(r.actions.map((x) => [x.key, x.priority])).toEqual([["eye:E", 3], ["Y", 1]]);
  });
  it("a player's own actions at the same priority happen in the order they chose (Beads, then the Bowl)", () => {
    const sale = [c("shinobi_mask", { attached: [c("sacred_prayer_beads", { uid: "PB" })] }), c("sacrificial_bowl", { uid: "B" })];
    const kept = [held("lyre_of_apollo", "L"), held("pans_flute", "P")];
    const choices = { PB: { uid: "L", card: "lyre_of_apollo" }, B: ["L", "P"] };
    const beadsFirst = one(sale, { kept, choices: { ...choices, actionOrder: ["PB", "B"] } });
    expect(beadsFirst.destroyed.map((d) => d.uid)).toEqual(["P"]); // the Lyre was back in the deck already
    const bowlFirst = one(sale, { kept, choices: { ...choices, actionOrder: ["B", "PB"] } });
    expect(bowlFirst.destroyed.map((d) => d.uid)).toEqual(["L", "P"]);
    expect(value(bowlFirst, "Shinobi Mask")).toEqual([60 + 50]); // the Beads still read the Lyre's base value
  });
  it("Obsidian Skull with 4 Curse of the Serpent: keeps the hand, the others +30", () => {
    const r = one([c("obsidian_skull"), c("serpent_locket"), c("serpents_eye"), c("mask_of_silence")], { kept: [held("lyre_of_apollo")] });
    expect(r.destroyed).toEqual([]);
    expect(value(r, "Serpent Locket")).toEqual([40 + 30]);
  });
  it("After the sale: the Urn (−1) pays before the Spear of Mercy (−2) looks for the least gold", () => {
    const [a, b] = run([
      player("A", [c("spear_of_mercy")], { gold: 500 }),
      player("B", [], { gold: 700, kept: [held("emperors_sealed_urn")] }),
    ], 5).players;
    // after the sale A has 740 and B 700; the Urn takes B to 1000, so the Spear pays A
    expect(b.gold).toEqual([{ source: "Emperor's Sealed Urn", amount: 300, afterSale: true, priority: -1 }]);
    expect(a.gold).toEqual([{ source: "Spear of Mercy (A)", amount: 240, afterSale: true, priority: -2 }]);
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
