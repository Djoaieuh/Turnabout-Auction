// One handler per card, written against the exact 0.4 text (see written-for.ts).
// Rulings: docs/rulings.md.
import {
  alive, allUnits, choice, handNow, count, countSet, destroyHeld, destroyItem, erasOf, flat, fromEra, isLastTurn, mult, serpents, state,
  unitsOf, weight, type Ctx, type Held, type Item, type Player, type Unit,
} from "./context.js";
import { writtenFor } from "./written-for.js";
import { cardLabel, L, setLabel } from "../i18n.js";
import type { NextDrawEffect, StepAction } from "./types.js";

export interface Handler {
  hash: string;
  /** Turns off other artefacts' effects (Hollow Statue, Mask of Silence). */
  effects?(i: Item, ctx: Ctx, setActive: (i: Item, on: boolean) => void): void;
  /** Step 2 (Priority +X keyword): the question it asks, whether it acts at all this turn (default yes), and the action.
   * Its sell value is still worked out in Step 3. */
  kind?: StepAction["kind"];
  acts?(i: Item, ctx: Ctx): boolean;
  act?(i: Item, ctx: Ctx): void;
  baseOrder?: number;
  base?(i: Item, ctx: Ctx): void;
  /** Sets i.conds: one entry per "If" on the card. */
  conditions?(i: Item, ctx: Ctx): void;
  flat?(i: Item, ctx: Ctx): void;
  /** After every flat change: reacts to the gains (Cleopatra's Jewelry Box). */
  react?(i: Item, ctx: Ctx): void;
  mult?(i: Item, ctx: Ctx): void;
  gold?(i: Item, ctx: Ctx): void;
  /** Step 4 (Priority −X keyword), once every player has been paid; `level` is the card's priority (Spear of Mercy, Obsidian Skull). */
  after?(i: Item, ctx: Ctx, level: number): void;
  /** Step 4, for a card still in your hand (Emperor's Sealed Urn). */
  kept?(h: Held, p: Player, ctx: Ctx, level: number): void;
  nextTurn?(i: Item, ctx: Ctx): void;
}

const mine = (i: Item) => alive(i.owner);
const others = (i: Item) => mine(i).filter((x) => x !== i);
const otherPlayers = (i: Item, ctx: Ctx) => ctx.players.filter((p) => p !== i.owner);
const egyptian = (x: Item) => fromEra(x, "Egyptian");
const japanese = (x: Item) => fromEra(x, "Feudal Japan");
const note = (i: Item, effect: string, draw?: NextDrawEffect[]) => i.owner.result.nextTurn.push({ source: cardLabel(i.card), effect, ...(draw ? { draw } : {}) });
/** "A and B" / "A et B" */
const and = (xs: string[]) => xs.join(L(" and ", " et "));
const conds = (...c: boolean[]) => (i: Item) => { i.conds = c; };
/** A gain, then the same gain again for Egyptian artefacts: two separate gains (Cleopatra's Jewelry Box reacts to each). */
const gainAgainIfEgyptian = (t: Item | Unit, value: number, again: number, src: Item) => {
  flat(t, value, src);
  if (egyptian("units" in t ? t : t.item)) flat(t, again, src);
};

function arts(partners: [string, string]): Partial<Handler> {
  const exact3 = (i: Item) => countSet(i.owner, "The Arts") === 3;
  const pair = (i: Item) => {
    const o = others(i).filter((x) => x.card.set === "The Arts").map((x) => x.card.id).sort();
    return exact3(i) && o.length === 2 && o.join() === [...partners].sort().join();
  };
  return {
    conditions(i) { i.conds = [exact3(i), pair(i)]; },
    mult(i) {
      if (exact3(i)) mult(i, 2, i);
      if (pair(i)) mult(i, 3, i);
    },
  };
}

const h: Record<string, Partial<Handler>> = {
  // ---------------- Egyptian ----------------
  cleopatras_earring: { mult(i) { if (i.attachedTo) mult(i.attachedTo, 2, i); } },
  cleopatras_crown: { flat(i) { for (const x of others(i)) gainAgainIfEgyptian(x, 10, 10, i); } },
  cleopatras_mirror: {
    conditions(i) { i.conds = [mirrorGroups(i).length > 0]; },
    flat(i) { for (const x of mirrorGroups(i).flat()) gainAgainIfEgyptian(x, 20, 20, i); },
  },
  // Container: 2. +20 more for every gain a stored artefact gets from an artefact other than the box
  // (each unit of Royal Doubloons separately; losses aren't gains).
  cleopatras_jewelry_box: {
    react(i) {
      for (const s of i.stored) for (const u of s.units) {
        const gains = u.mods.filter((m) => m.kind === "flat" && m.value > 0 && m.from !== i.uid).length;
        for (let k = 0; k < gains; k++) flat(u, 20, i);
      }
    },
  },
  // Priority +1: the artefact is chosen in Step 2; it gains in Step 3.
  cleopatras_pearls: {
    kind: "pearls",
    act(i) {
      const uid = choice<string>(i, undefined, i.uid, L("Choose the artefact that gets +10 (it can be the Pearls).", "Choisissez l'artéfact qui gagne +10 (ce peut être les Perles)."));
      i.did.target = (mine(i).find((x) => x.uid === uid) ?? i).uid;
    },
    flat(i) { gainAgainIfEgyptian(mine(i).find((x) => x.uid === i.did.target) ?? i, 10, 10, i); },
  },
  mummys_sarcophagus: { nextTurn(i) { note(i, L(`${i.owner.id} cannot draw artefacts.`, `${i.owner.id} ne peut pas piocher d'artéfacts.`), [{ player: i.owner.id, none: true }]); } },
  mummys_collar: {
    flat(i) {
      const n = others(i).flatMap((x) => x.units).filter((u) => u.base >= 80).length;
      flat(i, 60 * n, i);
    },
  },
  cursed_scepter: {
    nextTurn(i, ctx) {
      const o = otherPlayers(i, ctx).map((p) => p.id);
      note(i, L(`Every other player${o.length ? ` (${o.join(", ")})` : ""} draws 1 extra artefact.`, `Chaque autre joueur${o.length ? ` (${o.join(", ")})` : ""} pioche 1 artéfact de plus.`), o.map((player) => ({ player, extra: 1 })));
    },
  },
  mummys_mask: { conditions: conds(false) }, // "If this is ever put on display": a sold Mask never was
  ankh_of_osiris: {}, // handled by the engine: sells for its base value, which can't change either
  sun_disk: {
    flat(i, ctx) { for (const u of allUnits(ctx)) { flat(u, 20, i); if (egyptian(u.item)) flat(u, 30, i); } },
  },
  crown_of_ra: {
    mult(i, ctx) {
      if (ctx.crownOfRaActive) return; // only one Crown of Ra per selling phase
      ctx.crownOfRaActive = true;
      for (const u of allUnits(ctx)) mult(u, 2, i);
    },
  },
  golden_scarab: { mult(i) { mult(i, 2, i); } },
  // In each player's sale, the *other* artefact (never the Lens itself) with the lowest base value (after base value changes)
  // is doubled, tripled if Egyptian. Royal Doubloons count as 4 artefacts of a quarter of its base value. On a tie, that sale's owner chooses.
  lens_of_ra: {
    conditions(i, ctx) { i.conds = ctx.players.map((p) => lensTarget(i, p)).filter((u): u is Unit => !!u).map((u) => egyptian(u.item)); },
    mult(i, ctx) {
      for (const p of ctx.players) {
        const u = lensTarget(i, p);
        if (u) mult(u, egyptian(u.item) ? 3 : 2, i);
      }
    },
  },
  // Priority +3: every player destroys one of their sold artefacts (no longer sold) for 2× its base value.
  eye_of_ra: {
    kind: "eye",
    act(i, ctx) {
      for (const p of ctx.players) {
        const options = alive(p);
        if (!options.length) continue;
        const cheapest = [...options].sort((a, b) => a.base - b.base)[0];
        const uid = choice<string>(p, `eye:${i.uid}`, cheapest.uid, L(`${cardLabel(i.card)} (${i.owner.id}): choose one of your sold artefacts to destroy.`, `${cardLabel(i.card)} (${i.owner.id}) : choisissez un de vos artéfacts vendus à détruire.`));
        const t = options.find((x) => x.uid === uid) ?? cheapest;
        const gold = 2 * t.base;
        destroyItem(t, cardLabel(i.card));
        if (gold) p.result.gold.push({ source: L(`${cardLabel(i.card)} (${cardLabel(t.card)} destroyed)`, `${cardLabel(i.card)} (${cardLabel(t.card)} détruit)`), amount: gold });
      }
    },
  },

  // ---------------- Pirate ----------------
  forged_royal_seal: { flat(i) { for (const x of others(i)) for (const u of x.units) if (u.base <= 40) flat(u, 30, i); } },
  // "gain 20 more" is a second, separate gain (Joe, 3 Dec)
  smugglers_secret_map: { flat(i) { for (const x of others(i)) { flat(x, 10, i); if (!fromEra(x, "Pirate")) flat(x, 20, i); } } },
  bottomless_rum_barrel: {
    conditions(i) { i.conds = [count(i.owner) >= 7]; },
    flat(i) { if (count(i.owner) >= 7) for (const x of mine(i)) flat(x, 20, i); },
  },
  hollow_statue: { effects(i, _c, set) { for (const s of i.stored) set(s, false); } },
  royal_doubloons: {}, // handled by the engine: 4 units of a quarter of its base value
  // +40 for every other Lost Treasure destroyed with this ability since the start of the game, by anyone (a sold one never was).
  captain_kidds_lost_treasure: { flat(i, ctx) { flat(i, 40 * ctx.lostTreasures, i); } }, // the ability itself is in the trading phase
  captains_ledger: { flat(i) { flat(i, 50 * new Set(i.owner.input.tradedWith ?? []).size, i); } },
  // Container: 3. Only sold with artefacts from 3 different Eras inside, Pirate not counted (checked when the sale is chosen).
  captains_trophy_chest: { conditions(i) { i.conds = [trophyEras(i).size >= 3]; } },
  explorers_golden_compass: {}, // after a trade, in the trading phase
  // One gain per other artefact: 20, or 40 if it isn't from the Pirate Era (Royal Doubloons is 4 artefacts).
  golden_ships_wheel: {
    flat(i) { for (const x of others(i)) for (let k = 0; k < weight(x); k++) flat(i, fromEra(x, "Pirate") ? 20 : 40, i); },
  },
  // For each Era other than Pirate in the sale: +50 to itself (one gain per Era) and +20 to your artefacts from that Era.
  seven_seas_globe: {
    flat(i) {
      for (const era of saleEras(i.owner)) {
        flat(i, 50, i);
        for (const x of mine(i)) if (fromEra(x, era)) flat(x, 20, i);
      }
    },
  },

  // ---------------- Ancient Greece ----------------
  marble_bust: arts(["marble_head", "marble_legs"]),
  marble_head: arts(["marble_bust", "marble_legs"]),
  marble_legs: arts(["marble_head", "marble_bust"]),
  lyre_of_apollo: arts(["pans_flute", "satyrs_drum"]),
  pans_flute: arts(["lyre_of_apollo", "satyrs_drum"]),
  satyrs_drum: arts(["lyre_of_apollo", "pans_flute"]),
  champions_chariot: {
    conditions(i, ctx) { i.conds = [otherPlayers(i, ctx).some((p) => count(p) > count(i.owner))]; },
    flat(i) { if (i.conds[0]) flat(i, -80, i); },
  },
  hermess_sandals: {
    conditions(i) { i.conds = [!state(i).obtainedThisTurn]; },
    flat(i) { if (i.conds[0]) flat(i, -80, i); },
  },
  torch_of_olympia: {
    conditions(i) { i.conds = [!i.owner.input.firstTrade]; },
    flat(i) { if (i.conds[0]) flat(i, -40, i); },
  },
  victors_crown: {
    conditions(i, ctx) { i.conds = [highestMine(i, ctx).length > 0]; },
    mult(i, ctx) {
      const best = highestMine(i, ctx);
      if (!best.length) return;
      const fallback = (best.find((x) => x !== i) ?? i).uid;
      const uid = best.length > 1 ? choice<string>(i, undefined, fallback, L("Choose which of your highest-base-value artefacts to double.", "Choisissez lequel de vos artéfacts à la plus haute valeur de base doubler.")) : best[0].uid;
      const t = best.find((x) => x.uid === uid) ?? best[0];
      mult(t, 2, i);
      mult(i, 2, i); // if the Crown is the one doubled, it is doubled twice
    },
  },
  tablet_of_the_oracle: {
    flat(i) { for (const x of mine(i)) if (x.active && x.automated) flat(x, 30 * x.conds.filter(Boolean).length, i); },
  },
  dionysuss_wine_cup: {
    conditions(i, ctx) { i.conds = otherPlayers(i, ctx).map((p) => tradedWith(i.owner, p)); },
    nextTurn(i, ctx) {
      for (const p of otherPlayers(i, ctx)) if (tradedWith(i.owner, p)) note(i, L(`${i.owner.id} and ${p.id} each draw 1 extra artefact.`, `${i.owner.id} et ${p.id} piochent chacun 1 artéfact de plus.`), [{ player: i.owner.id, extra: 1 }, { player: p.id, extra: 1 }]);
    },
  },
  scales_of_themis: {
    conditions(i) {
      const g = groups(i.owner);
      const same = g.length === 2 && g[0].n === g[1].n;
      i.conds = [same, g.length === 2 && g.every((x) => x.era === "Ancient Greece")];
    },
    flat(i) {
      if (!i.conds[0]) return;
      for (const x of mine(i)) { flat(x, 30, i); if (i.conds[1]) flat(x, 30, i); }
    },
  },
  midass_coin: {
    // Per other player, two conditions: "If you have less gold" and "If not" (ruling: "If not" is a condition)
    conditions(i, ctx) { i.conds = otherPlayers(i, ctx).flatMap((p) => [i.owner.gold < p.gold, !(i.owner.gold < p.gold)]); },
    flat(i, ctx) {
      for (const p of otherPlayers(i, ctx)) {
        if (i.owner.gold < p.gold) for (const x of others(i)) flat(x, 20, i);
        else flat(i, 20, i);
      }
    },
  },

  // ---------------- Feudal Japan ----------------
  secret_scroll: {
    flat(i) { for (const x of mine(i)) if (state(x).revealedThisTurn) { flat(x, 30, i); if (x.card.set === "Ninja") flat(x, 30, i); } },
  },
  shinobi_mask: {
    conditions(i) { i.conds = [!!state(i).revealedThisTurn]; },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
  },
  spymasters_mirror: { conditions: conds(false) }, // trading phase only; a sold Mirror isn't in your reserve
  shadow_double: {},
  shadow_purse: { conditions: conds(false) }, // trading phase only
  // Tripled. Priority −2, after the sale: the player with the least gold gains that much.
  spear_of_mercy: {
    mult(i) { mult(i, 3, i); },
    after(i, ctx, level) {
      const value = i.owner.result.units.filter((u) => u.uid === i.uid).reduce((s, u) => s + u.value, 0);
      // gold once everyone has been paid and every earlier After the sale effect is done (the Urn, −1), not the same-moment ones
      const goldNow = (p: Player) => p.gold + p.result.saleTotal + p.result.gold.filter((g) => !g.afterSale || (g.priority ?? 0) > level).reduce((s, g) => s + g.amount, 0);
      const least = Math.min(...ctx.players.map(goldNow));
      const tied = ctx.players.filter((p) => goldNow(p) === least);
      let who = tied.includes(i.owner) ? i.owner : tied[0];
      if (tied.length > 1 && !tied.includes(i.owner)) {
        const id = choice<string>(i, undefined, who.id, L(`${cardLabel(i.card)}: ${and(tied.map((p) => p.id))} are tied for least gold. Choose who gains it.`, `${cardLabel(i.card)} : ${and(tied.map((p) => p.id))} sont à égalité avec le moins d'or. Choisissez qui le gagne.`));
        who = tied.find((p) => p.id === id) ?? who;
      }
      if (value) who.result.gold.push({ source: `${cardLabel(i.card)} (${i.owner.id})`, amount: value, afterSale: true, priority: level });
    },
  },
  // More than half of what you sell (Royal Doubloons is 4) from Feudal Japan: all +20, and the others +20 more.
  warlords_golden_helmet: {
    conditions(i) { i.conds = [2 * japaneseCount(i.owner) > count(i.owner)]; },
    flat(i) {
      if (!i.conds[0]) return;
      for (const x of mine(i)) { flat(x, 20, i); if (!japanese(x)) flat(x, 20, i); }
    },
  },
  imperial_war_wagon: {}, // Container: 2. Its stored artefacts also count as Feudal Japan: erasOf() in context.ts
  // +30 for each other Feudal Japan artefact sold (one gain each).
  samurai_clan_banner: { flat(i) { for (const x of others(i)) if (japanese(x)) for (let k = 0; k < weight(x); k++) flat(i, 30, i); } },
  // Attachment: Any. +20 to what it's attached to; ×2 too if that's the only artefact from its Set in the sale.
  samurai_family_crest: {
    conditions(i) { i.conds = [!!i.attachedTo && countSet(i.owner, i.attachedTo.card.set) === 1]; },
    flat(i) { if (i.attachedTo) flat(i.attachedTo, 20, i); },
    mult(i) { if (i.conds[0]) mult(i.attachedTo!, 2, i); },
  },
  golden_lotus: {
    conditions(i) { i.conds = [mine(i).every(japanese)]; },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
  },
  // ×0 when sold on the turn its seller drew it (received by trade doesn't count).
  golden_buddha: {
    conditions(i) { i.conds = [!!state(i).drawnThisTurn]; },
    mult(i) { if (i.conds[0]) mult(i, 0, i); },
  },
  // Priority +1, Attachment: Feudal Japan. An artefact from the hand goes back into the deck (it isn't destroyed);
  // the artefact it's attached to gains that artefact's base value.
  sacred_prayer_beads: {
    kind: "beads",
    acts(i) { return handNow(i.owner).length > 0 || i.owner.input.choices?.[i.uid] !== undefined; },
    act(i, ctx) {
      const pick = choice<{ uid?: string; card?: string } | string | null>(i, undefined, null, L("Choose an artefact from your hand to shuffle back into the deck.", "Choisissez un artéfact de votre main à remettre dans la pioche."));
      if (!pick) return;
      const uid = typeof pick === "string" ? pick : pick.uid;
      const k = i.owner.kept.findIndex((h) => h.uid === uid && !h.destroyed);
      const card = k >= 0 ? i.owner.kept.splice(k, 1)[0].card : typeof pick === "object" && pick.card ? ctx.catalog.get(pick.card) : undefined;
      i.did.shuffledBase = card?.baseValue ?? 0;
    },
    flat(i) { if (i.attachedTo && i.did.shuffledBase) flat(i.attachedTo, i.did.shuffledBase, i); },
  },
  // −70 for every Set in the sale, stored and attached artefacts' Sets included (Joe, 11 Dec).
  pot_of_moderation: { flat(i) { flat(i, -70 * setsSold(i.owner).length, i); } },
  // Priority +1: you can choose 2 artefacts you are selling; their base values are swapped (after the Eye of Ra, +3).
  yin_yang_medallion: {
    kind: "yinyang",
    act(i) {
      const pick = choice<[string, string] | null>(i, undefined, null, "");
      if (!pick) return;
      const [a, b] = pick.map((uid) => mine(i).find((x) => x.uid === uid));
      if (!a || !b || a === b || a.card.id === "ankh_of_osiris" || b.card.id === "ankh_of_osiris") return; // Ankh's base value cannot change
      [a.base, b.base] = [b.base, a.base];
    },
  },

  // ---------------- Aztec Empire ----------------
  // Priority +1: you can destroy up to 2 artefacts from your hand (Joe, 11 Dec: 0, 1 or 2). +30 each; ×2 if 2 from the same Set.
  sacrificial_bowl: {
    kind: "bowl",
    acts(i) { return handNow(i.owner).length > 0 || i.owner.input.choices?.[i.uid] !== undefined; },
    act(i) {
      const v = choice<string[] | string | null>(i, undefined, null, L("You can choose up to 2 artefacts from your hand to destroy.", "Vous pouvez choisir jusqu'à 2 artéfacts de votre main à détruire."));
      const uids = [...new Set(Array.isArray(v) ? v : typeof v === "string" && v ? [v] : [])].slice(0, 2);
      i.did.destroyed = [];
      for (const uid of uids) {
        const h = handNow(i.owner).find((x) => x.uid === uid);
        if (!h) continue;
        destroyHeld(i.owner, h, cardLabel(i.card));
        i.did.destroyed.push(h);
      }
    },
    conditions(i) { const d = i.did.destroyed ?? []; i.conds = [d.length === 2 && d[0].card.set === d[1].card.set]; },
    flat(i) { flat(i, 30 * (i.did.destroyed?.length ?? 0), i); },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
  },
  heart_of_obsidian: { conditions: conds(false) }, // a sold Heart that isn't destroyed; the destroyed bonus is in the engine
  omen_stone: {},
  devouring_idol: { flat(i) { flat(i, 50 * i.owner.destroyedCount, i); } },
  // Priority −1: on the last turn, if it's still in your hand after the sale, destroy it for 300 gold.
  emperors_sealed_urn: {
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner), false]; }, // sold, so not "still in your hand"
    kept(h, p, ctx, level) {
      if (h.destroyed || !isLastTurn(ctx, p)) return;
      destroyHeld(p, h, cardLabel(h.card), "afterSale"); // after the sale, so it doesn't count for the Devouring Idol
      p.result.gold.push({ source: cardLabel(h.card), amount: 300, afterSale: true, priority: level });
    },
  },
  eclipse_stone: {}, // read by isLastTurn(): only its owner's last-turn effects
  calendar_stone: {
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner)]; },
    flat(i, ctx) { flat(i, 20 * ctx.turn, i); },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
  },
  // Priority +2, if this is the last turn: draw 3 (the table draws them into your hand: `{ drew, destroy }`), destroy any of them, +40 each.
  torch_of_the_last_day: {
    kind: "torch",
    acts(i, ctx) { return isLastTurn(ctx, i.owner); },
    act(i) {
      const v = choice<{ drew?: string[]; destroy?: string[] } | string[] | null>(i, undefined, null, L("Draw 3 artefacts, then choose which of them to destroy.", "Piochez 3 artéfacts, puis choisissez lesquels détruire."));
      const drew = v && !Array.isArray(v) ? v.drew : undefined;
      const uids = [...new Set(Array.isArray(v) ? v : v?.destroy ?? [])].filter((u) => !drew || drew.includes(u)).slice(0, 3);
      i.did.destroyed = [];
      for (const uid of uids) {
        const h = handNow(i.owner).find((x) => x.uid === uid);
        if (!h) continue;
        destroyHeld(i.owner, h, cardLabel(i.card));
        i.did.destroyed.push(h);
      }
    },
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner)]; },
    flat(i) { flat(i, 40 * (i.did.destroyed?.length ?? 0), i); },
  },
  prophetic_scroll: {
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner)]; },
    mult(i) { if (i.conds[0] && i.attachedTo) mult(i.attachedTo, 2, i); },
  },
  mask_of_silence: {
    effects(i, _c, set) { if (i.attachedTo && serpentsByItems(i.owner) < 4) set(i.attachedTo, false); },
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
    mult(i) { if (i.conds[0] && i.attachedTo) mult(i.attachedTo, 2, i); },
  },
  necklace_of_quetzalcoatl: {
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
    nextTurn(i) {
      if (serpents(i.owner) >= 4) note(i, L(`${i.owner.id} draws 2 extra artefacts.`, `${i.owner.id} pioche 2 artéfacts de plus.`), [{ player: i.owner.id, extra: 2 }]);
      else note(i, L(`${i.owner.id} must destroy 2 artefacts from their hand at the end of the draw phase.`, `${i.owner.id} doit détruire 2 artéfacts de sa main à la fin de la phase de pioche.`), [{ player: i.owner.id, destroy: 2 }]);
    },
  },
  serpent_locket: {
    baseOrder: 2,
    base(i) {
      const a = i.attachedTo;
      const b = i.stored[0];
      if (!a || !b || a.destroyed || b.destroyed) return;
      if (a.card.id === "ankh_of_osiris" || b.card.id === "ankh_of_osiris") return; // Ankh's base value cannot change
      if (serpents(i.owner) >= 4) [a.base, b.base] = [a.base + b.base, b.base + a.base];
      else {
        const s = Math.min(30, a.base);
        a.base -= s;
        b.base += s;
      }
    },
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
  },
  // Priority −2, after the sale: destroy your entire hand, unless you sold 4+ Curse of the Serpent (then +30 to your
  // other artefacts during the sale, and you keep your hand). Destroyed after the sale, so it's too late for this turn's sale.
  obsidian_skull: {
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
    flat(i) { if (i.conds[0]) for (const x of others(i)) flat(x, 30, i); },
    after(i) {
      if (i.conds[0]) return;
      for (const k of i.owner.kept) destroyHeld(i.owner, k, cardLabel(i.card), "afterSale");
    },
  },
  // At most 500 gold from your sale (gold from other effects isn't capped), unless 4+ Serpent: then doubled instead.
  serpents_eye: {
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
    gold(i) {
      const r = i.owner.result;
      if (i.conds[0] || r.saleTotal <= 500) return;
      r.cappedFrom = r.cappedFrom ?? r.saleTotal;
      r.saleTotal = 500;
    },
  },
};

// ---- helpers ----
function serpentsByItems(p: Player) {
  return alive(p).filter((x) => x.card.set === "Curse of the Serpent").length;
}
function mirrorGroups(i: Item): Item[][] {
  const by = new Map<string, Item[]>();
  for (const x of mine(i)) by.set(x.card.id, [...(by.get(x.card.id) ?? []), x]);
  return [...by.values()].filter((g) => g.length >= 2);
}
function setsSold(p: Player): string[] {
  return [...new Set(alive(p).map((x) => x.card.set))];
}
function groups(p: Player) {
  const by = new Map<Item, number>();
  for (const x of alive(p)) by.set(x.outer, (by.get(x.outer) ?? 0) + weight(x));
  const bySet = new Map<string, { n: number; era: string }>();
  for (const [outer, n] of by) {
    const g = bySet.get(outer.card.set) ?? { n: 0, era: outer.card.era };
    g.n += n;
    bySet.set(outer.card.set, g);
  }
  return [...bySet.values()];
}
function tradedWith(p: Player, q: Player) {
  return (p.input.tradedWith ?? []).includes(q.id);
}
function highestMine(i: Item, ctx: Ctx): Item[] {
  const top = Math.max(...allUnits(ctx).map((u) => u.base));
  return mine(i).filter((x) => x.units.some((u) => u.base === top));
}
/** Lens of Ra: the unit with the lowest base value in p's sale, the Lens itself left out; on a tie, p's choice (`lens:<Lens uid>`). */
function lensTarget(i: Item, p: Player): Unit | null {
  const units = unitsOf(p).filter((u) => u.item !== i);
  if (!units.length) return null;
  const top = Math.min(...units.map((u) => u.base));
  const tied = units.filter((u) => u.base === top);
  if (tied.length === 1) return tied[0];
  const uid = choice<string>(p, `lens:${i.uid}`, tied[0].uid, L(`${cardLabel(i.card)} (${i.owner.id}): several of your artefacts share the lowest base value. Choose the one it doubles.`, `${cardLabel(i.card)} (${i.owner.id}) : plusieurs de vos artéfacts ont la plus basse valeur de base. Choisissez celui qu'elle double.`));
  return tied.find((u) => u.uid === uid) ?? tied[0];
}
/** How many of p's artefacts (Royal Doubloons is 4) count as Feudal Japan. */
function japaneseCount(p: Player) {
  return alive(p).filter(japanese).reduce((s, x) => s + weight(x), 0);
}
/** Every Era in p's sale except Pirate (an Imperial War Wagon's cards count as Feudal Japan too). */
function saleEras(p: Player): string[] {
  return [...new Set(alive(p).flatMap(erasOf))].filter((e) => e !== "Pirate");
}
/** Eras inside a Captain's Trophy Chest, Pirate not counted. */
export function trophyEras(i: { stored: { card: { era: string } }[] }): Set<string> {
  return new Set(i.stored.map((s) => s.card.era).filter((e) => e !== "Pirate"));
}

export const handlers: Record<string, Handler> = Object.fromEntries(
  Object.entries(h).map(([id, def]) => [id, { ...def, hash: writtenFor[id] ?? "" } as Handler]),
);
