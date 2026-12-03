// One handler per card, written against the exact 0.2 text (see written-for.ts).
// Rulings: docs/rulings.md.
import {
  alive, allUnits, choice, handNow, count, countSet, destroyHeld, destroyItem, flat, isLastTurn, maxKeptBase, mult, serpents, state,
  unitsOf, weight, type Ctx, type Held, type Item, type Player, type Unit,
} from "./context.js";
import { writtenFor } from "./written-for.js";
import { cardLabel, L, setLabel } from "../i18n.js";
import type { NextDrawEffect } from "./types.js";

export interface Handler {
  hash: string;
  /** Turns off other artefacts' effects (Hollow Statue, Mask of Silence). */
  effects?(i: Item, ctx: Ctx, setActive: (i: Item, on: boolean) => void): void;
  /** Before unveiling: how many artefacts from the hand this card can set aside, face down, to be destroyed during the sale (Dagger, Torch). */
  setAside?(i: Item, ctx: Ctx): number;
  /** Before unveiling, after the sale is set aside: base value swaps chosen with the sale (Yin-Yang Medallion). */
  beforeUnveil?(i: Item, ctx: Ctx): void;
  /** On unveiling. `unveilFirst` effects (Eye of Ra) happen before every other one, for all players. */
  unveilFirst?: boolean;
  unveil?(i: Item, ctx: Ctx): void;
  baseOrder?: number;
  base?(i: Item, ctx: Ctx): void;
  /** Sets i.conds: one entry per "If" on the card. */
  conditions?(i: Item, ctx: Ctx): void;
  flat?(i: Item, ctx: Ctx): void;
  /** After every flat change: reacts to the gains (Cleopatra's Jewelry Box). */
  react?(i: Item, ctx: Ctx): void;
  mult?(i: Item, ctx: Ctx): void;
  gold?(i: Item, ctx: Ctx): void;
  /** After the sale, once every player has been paid (Spear of Mercy). */
  afterSale?(i: Item, ctx: Ctx): void;
  /** After the sale, for cards still in your hand (Emperor's Sealed Urn). */
  kept?(h: Held, p: Player, ctx: Ctx): void;
  nextTurn?(i: Item, ctx: Ctx): void;
}

/** Cards whose choices are made before unveiling, secretly with the sale (a Forgery's copy is on the sale itself). */
export const BEFORE_UNVEILING = new Set(["obsidian_dagger", "torch_of_the_last_day", "yin_yang_medallion"]);

const mine = (i: Item) => alive(i.owner);
const others = (i: Item) => mine(i).filter((x) => x !== i);
const otherPlayers = (i: Item, ctx: Ctx) => ctx.players.filter((p) => p !== i.owner);
const egyptian = (x: Item) => x.card.era === "Egyptian";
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
  cleopatras_pearls: {
    flat(i) {
      const uid = choice<string>(i, undefined, i.uid, L("Choose the artefact that gets +10 (it can be the Pearls).", "Choisissez l'artéfact qui gagne +10 (ce peut être les Perles)."));
      const t = mine(i).find((x) => x.uid === uid) ?? i;
      gainAgainIfEgyptian(t, 10, 10, i);
    },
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
  golden_scarab: { mult(i) { mult(i, 3, i); } },
  // In each player's sale, the artefact with the highest base value (after base value changes) is doubled, tripled if Egyptian.
  // Royal Doubloons count as 4 artefacts of a quarter of its base value. On a tie, that sale's owner chooses.
  lens_of_ra: {
    conditions(i, ctx) { i.conds = ctx.players.filter((p) => unitsOf(p).length).map((p) => egyptian(lensTarget(i, p).item)); },
    mult(i, ctx) {
      for (const p of ctx.players) {
        if (!unitsOf(p).length) continue;
        const u = lensTarget(i, p);
        mult(u, egyptian(u.item) ? 3 : 2, i);
      }
    },
  },
  // On unveiling, before any other effect: every player destroys one of their sold artefacts (no longer sold) for 2× its base value.
  eye_of_ra: {
    unveilFirst: true,
    unveil(i, ctx) {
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
  // Every other Map Piece you've sold this game, the ones in this sale included.
  captain_kidds_map_piece: {
    flat(i) {
      const here = mine(i).filter((x) => x.card.id === "captain_kidds_map_piece").length;
      flat(i, 40 * ((i.owner.input.mapPartsSoldBefore ?? 0) + here - 1), i);
    },
  },
  sealed_treasure_chest: {}, // trading phase only
  forged_royal_seal: { flat(i) { for (const x of others(i)) for (const u of x.units) if (u.base <= 40) flat(u, 40, i); } },
  // "gain 20 more" is a second, separate gain (Joe, 3 Dec)
  smugglers_secret_map: { flat(i) { for (const x of others(i)) { flat(x, 10, i); if (x.card.era !== "Pirate") flat(x, 20, i); } } },
  bottomless_rum_barrel: {
    conditions(i) { i.conds = [count(i.owner) >= 7]; },
    flat(i) { if (count(i.owner) >= 7) for (const x of mine(i)) flat(x, 20, i); },
  },
  hollow_statue: { effects(i, _c, set) { for (const s of i.stored) set(s, false); } },
  royal_doubloons: {}, // handled by the engine: 4 units of a quarter of its base value
  company_ledger: { flat(i) { flat(i, 50 * new Set(i.owner.input.tradedWith ?? []).size, i); } },
  royal_seal: {
    conditions(i) { i.conds = mine(i).map((x) => weight(x) === 1 && countSet(i.owner, x.card.set) === 1); },
    mult(i) { for (const x of mine(i)) if (weight(x) === 1 && countSet(i.owner, x.card.set) === 1) mult(x, 2, i); },
  },
  golden_chest: { flat(i) { for (const s of i.stored) flat(s, 40, i); } },
  exotic_vase: {
    conditions(i) { i.conds = [!!state(i).obtainedByTrade]; },
    flat(i) { if (state(i).obtainedByTrade) flat(i, 70, i); },
  },
  merchants_globe: {
    conditions(i) { i.conds = [setsSold(i.owner).length >= 3]; },
    mult(i) {
      const sets = setsSold(i.owner);
      if (sets.length < 3) return;
      const picks = choice<Record<string, string>>(i, undefined, {}, L("Choose one artefact from each Set to double.", "Choisissez un artéfact de chaque collection à doubler."));
      for (const set of sets) {
        const inSet = mine(i).filter((x) => x.card.set === set);
        const t = inSet.find((x) => x.uid === picks[set]) ?? inSet[0];
        mult(t, 2, i);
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
      for (const x of mine(i)) { flat(x, 20, i); if (i.conds[1]) flat(x, 20, i); }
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
  // Tripled. After the sale: the player with the least gold once everyone has been paid gains that much.
  spear_of_mercy: {
    mult(i) { mult(i, 3, i); },
    afterSale(i, ctx) {
      const value = i.owner.result.units.filter((u) => u.uid === i.uid).reduce((s, u) => s + u.value, 0);
      // gold once everyone has been paid, before any After the sale effect (Joe, 3 Dec)
      const goldNow = (p: Player) => p.gold + p.result.saleTotal + p.result.gold.filter((g) => !g.afterSale).reduce((s, g) => s + g.amount, 0);
      const least = Math.min(...ctx.players.map(goldNow));
      const tied = ctx.players.filter((p) => goldNow(p) === least);
      let who = tied.includes(i.owner) ? i.owner : tied[0];
      if (tied.length > 1 && !tied.includes(i.owner)) {
        const id = choice<string>(i, undefined, who.id, L(`${cardLabel(i.card)}: ${and(tied.map((p) => p.id))} are tied for least gold. Choose who gains it.`, `${cardLabel(i.card)} : ${and(tied.map((p) => p.id))} sont à égalité avec le moins d'or. Choisissez qui le gagne.`));
        who = tied.find((p) => p.id === id) ?? who;
      }
      if (value) who.result.gold.push({ source: `${cardLabel(i.card)} (${i.owner.id})`, amount: value, afterSale: true });
    },
  },
  rearguard_banner: {
    conditions(i) { i.conds = [setsSold(i.owner).length > 1]; },
    flat(i) {
      const sets = setsSold(i.owner);
      if (sets.length < 2) return;
      const sizes = sets.map((s) => ({ s, n: countSet(i.owner, s) }));
      const top = Math.max(...sizes.map((x) => x.n));
      const tied = sizes.filter((x) => x.n === top).map((x) => x.s);
      const most = tied.length > 1 ? choice<string>(i, undefined, tied[0], L(`${cardLabel(i.card)}: ${and(tied)} are tied. Choose the Set you're selling the most of.`, `${cardLabel(i.card)} : ${and(tied.map((t) => setLabel(t)))} sont à égalité. Choisissez la collection dont vous vendez le plus.`)) : tied[0];
      for (const x of mine(i)) if (x.card.set !== most) flat(x, 30, i);
    },
  },
  emperors_katana_stand: {
    conditions(i) { i.conds = [katanaEra(i) !== null]; },
    flat(i) {
      const era = katanaEra(i);
      if (era) for (const x of mine(i)) if (x.card.era === era) flat(x, 20, i);
    },
  },
  commanders_war_fan: {
    conditions(i) { i.conds = [count(i.owner) >= 7]; },
    flat(i) {
      const n = count(i.owner) - 1;
      if (count(i.owner) >= 7) {
        flat(i, 10 * n, i);
        for (const x of others(i)) flat(x, 10, i);
      } else flat(i, 30 * n, i);
    },
  },
  golden_daruma: {
    flat(i) {
      const unmet = mine(i).filter((x) => x.active && x.automated).reduce((s, x) => s + x.conds.filter((c) => !c).length, 0);
      for (const x of mine(i)) flat(x, 20 * unmet, i);
    },
  },
  golden_buddha: { flat(i) { flat(i, -50 * (count(i.owner) - 1), i); } },
  sacred_prayer_beads: { flat(i) { if (i.attachedTo) flat(i.attachedTo, maxKeptBase(i.owner), i); } },
  pot_of_moderation: { flat(i) { flat(i, -30 * (i.owner.input.trades ?? 0), i); } },
  // Before unveiling: 2 artefacts you are selling swap base values, before the Eye of Ra reads them (Joe, 3 Dec).
  yin_yang_medallion: {
    beforeUnveil(i) {
      const pick = choice<[string, string] | null>(i, undefined, null, "");
      if (!pick) return;
      const [a, b] = pick.map((uid) => mine(i).find((x) => x.uid === uid));
      if (!a || !b || a === b || a.card.id === "ankh_of_osiris" || b.card.id === "ankh_of_osiris") return; // Ankh's base value cannot change
      [a.base, b.base] = [b.base, a.base];
    },
  },
  temple_bell: {
    conditions(i) { i.conds = [count(i.owner) <= 5]; },
    flat(i) { if (i.conds[0]) for (const x of mine(i)) flat(x, maxKeptBase(i.owner), i); },
  },

  // ---------------- Aztec Empire ----------------
  // Before unveiling: you can set aside 1 artefact from your hand; it's destroyed during the sale, and all your artefacts gain 20.
  obsidian_dagger: {
    setAside() { return 1; },
    flat(i) { if (i.setAside.length) for (const x of mine(i)) flat(x, 20, i); },
  },
  sacrificial_bowl: {
    conditions(i) { i.conds = [handNow(i.owner).length === 0]; },
    mult(i) { if (i.conds[0]) mult(i, 3, i); },
  },
  heart_of_obsidian: { conditions: conds(false) }, // a sold Heart that isn't destroyed; the destroyed bonus is in the engine
  omen_stone: {},
  devouring_idol: { flat(i) { flat(i, 50 * i.owner.destroyedCount, i); } },
  emperors_sealed_urn: {
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner), false]; }, // sold, so not "still in your hand"
    kept(h, p, ctx) {
      if (h.destroyed || !isLastTurn(ctx, p)) return;
      h.destroyed = true; // after the sale, so it doesn't count for the Devouring Idol
      p.result.destroyed.push({ uid: h.uid, name: cardLabel(h.card), from: "hand", by: cardLabel(h.card), count: 1 });
      p.result.gold.push({ source: cardLabel(h.card), amount: 300, afterSale: true });
    },
  },
  eclipse_stone: {}, // read by isLastTurn(): only its owner's last-turn effects
  calendar_stone: {
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner)]; },
    flat(i, ctx) { flat(i, 20 * ctx.turn, i); },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
  },
  // Before unveiling, if this is the last turn: up to 3 artefacts from your hand set aside, destroyed during the sale, +50 each.
  torch_of_the_last_day: {
    setAside(i, ctx) { return isLastTurn(ctx, i.owner) ? 3 : 0; },
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner)]; },
    flat(i) { flat(i, 50 * i.setAside.length, i); },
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
  // On unveiling: destroy your entire hand, unless you sell 4+ Curse of the Serpent (then +30 to your other artefacts instead).
  obsidian_skull: {
    unveil(i) {
      if (serpents(i.owner) >= 4) return;
      for (const k of i.owner.kept) destroyHeld(i.owner, k, cardLabel(i.card));
    },
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
    flat(i) { if (i.conds[0]) for (const x of others(i)) flat(x, 30, i); },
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

  // ---------------- No Era ----------------
  convincing_forgery: {}, // handled by the engine: becomes the copied card (chosen before unveiling)
};

/** Cards whose own "On unveiling" effects the player puts in order (those that don't go first). */
export const ON_UNVEILING = new Set(Object.entries(h).filter(([, x]) => x.unveil && !x.unveilFirst).map(([id]) => id));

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
/** Lens of Ra: the unit with the highest base value in p's sale; on a tie, p's choice (`lens:<Lens uid>`). */
function lensTarget(i: Item, p: Player): Unit {
  const units = unitsOf(p);
  const top = Math.max(...units.map((u) => u.base));
  const tied = units.filter((u) => u.base === top);
  if (tied.length === 1) return tied[0];
  const uid = choice<string>(p, `lens:${i.uid}`, tied[0].uid, L(`${cardLabel(i.card)} (${i.owner.id}): several of your artefacts share the highest base value. Choose the one it doubles.`, `${cardLabel(i.card)} (${i.owner.id}) : plusieurs de vos artéfacts ont la plus haute valeur de base. Choisissez celui qu'elle double.`));
  return tied.find((u) => u.uid === uid) ?? tied[0];
}
function katanaEra(i: Item): string | null {
  if (!i.stored.length) return null;
  const eras = new Set(i.stored.map((s) => s.card.era));
  return eras.size === 1 ? [...eras][0] : null;
}

export const handlers: Record<string, Handler> = Object.fromEntries(
  Object.entries(h).map(([id, def]) => [id, { ...def, hash: writtenFor[id] ?? "" } as Handler]),
);
