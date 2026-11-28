// One handler per card, written against the exact 0.1 text (see written-for.ts).
// Rulings: docs/rulings.md.
import {
  alive, allUnits, choice, handNow, count, countSet, destroyHeld, destroyItem, flat, isLastTurn, maxKeptBase, mult, serpents, state,
  unitsOf, weight, type Ctx, type Held, type Item, type Player,
} from "./context.js";
import { writtenFor } from "./written-for.js";

export interface Handler {
  hash: string;
  /** Turns off other artefacts' effects (Smuggling Crate, Mask of Silence). */
  effects?(i: Item, ctx: Ctx, setActive: (i: Item, on: boolean) => void): void;
  destroyOrder?: number;
  destroy?(i: Item, ctx: Ctx): void;
  baseOrder?: number;
  base?(i: Item, ctx: Ctx): void;
  /** Sets i.conds: one entry per "If" on the card. */
  conditions?(i: Item, ctx: Ctx): void;
  flat?(i: Item, ctx: Ctx): void;
  mult?(i: Item, ctx: Ctx): void;
  gold?(i: Item, ctx: Ctx): void;
  /** For cards that act from your hand after the sale (Sealed Urn). */
  kept?(h: Held, p: Player, ctx: Ctx): void;
  nextTurn?(i: Item, ctx: Ctx): void;
}

const mine = (i: Item) => alive(i.owner);
const others = (i: Item) => mine(i).filter((x) => x !== i);
const otherPlayers = (i: Item, ctx: Ctx) => ctx.players.filter((p) => p !== i.owner);
const egyptian = (x: Item) => x.card.era === "Egyptian";
const note = (i: Item, effect: string) => i.owner.result.nextTurn.push({ source: i.card.name, effect });
const conds = (...c: boolean[]) => (i: Item) => { i.conds = c; };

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
  cleopatras_crown: { flat(i) { for (const x of others(i)) flat(x, egyptian(x) ? 30 : 20, i); } },
  cleopatras_mirror: {
    conditions(i) { i.conds = [mirrorGroups(i).length > 0]; },
    flat(i) { for (const x of mirrorGroups(i).flat()) flat(x, egyptian(x) ? 40 : 20, i); },
  },
  cleopatras_jewelry_box: { mult(i) { mult(i, 2, i); } },
  cleopatras_pearls: {
    flat(i) {
      const uid = choice<string>(i, undefined, i.uid, "Choose the artefact that gets +10 (it can be the Pearls).");
      const t = mine(i).find((x) => x.uid === uid) ?? i;
      flat(t, egyptian(t) ? 20 : 10, i);
    },
  },
  mummys_sarcophagus: { nextTurn(i) { note(i, `${i.owner.id} cannot draw new artefacts.`); } },
  mummys_collar: {
    flat(i) {
      const n = others(i).flatMap((x) => x.units).filter((u) => u.base >= 80).length;
      flat(i, 60 * n, i);
    },
  },
  cursed_scepter: {
    nextTurn(i, ctx) {
      const o = otherPlayers(i, ctx).map((p) => p.id);
      note(i, `Every other player${o.length ? ` (${o.join(", ")})` : ""} draws 1 extra artefact.`);
    },
  },
  mummys_mask: { conditions: conds(false) }, // "If this is ever put on display": a sold Mask never was
  ankh: {}, // handled by the engine: sells for its printed base value, base value can't change
  sun_disk: { flat(i, ctx) { for (const u of allUnits(ctx)) flat(u, egyptian(u.item) ? 40 : 20, i); } },
  crown_of_ra: {
    mult(i, ctx) {
      if (ctx.crownOfRaActive) return; // only one Crown of Ra per selling phase
      ctx.crownOfRaActive = true;
      for (const u of allUnits(ctx)) mult(u, 2, i);
    },
  },
  rising_sun_amulet: { nextTurn(i) { note(i, "Every player draws exactly 5 artefacts (replaces the draw up to 9 and any draw changes)."); } },
  lens_of_ra: {
    flat(i, ctx) {
      let ownLoss = 0;
      for (const p of ctx.players) {
        let lost = 0;
        for (const u of unitsOf(p)) {
          if (u.item === i || u.fixed) continue;
          flat(u, -10, i);
          lost += 10;
        }
        if (p === i.owner) ownLoss = lost;
        else if (lost) p.result.gold.push({ source: `Lens of Ra (${i.owner.id})`, amount: lost });
      }
      if (i.attachedTo) flat(i.attachedTo, ownLoss, i);
    },
  },
  altar_of_ra: {
    destroyOrder: 4,
    destroy(i, ctx) {
      for (const p of ctx.players) {
        const options = alive(p);
        if (!options.length) continue;
        const cheapest = [...options].sort((a, b) => a.base - b.base)[0];
        const uid = choice<string>(p, `altar:${i.uid}`, cheapest.uid, `Altar of Ra (${i.owner.id}): choose one of your sold artefacts to destroy.`);
        const t = options.find((x) => x.uid === uid) ?? cheapest;
        const gold = 2 * t.base;
        destroyItem(t, "Altar of Ra");
        if (gold) p.result.gold.push({ source: `Altar of Ra (${t.card.name} destroyed)`, amount: gold });
      }
    },
  },

  // ---------------- Pirate ----------------
  treasure_map_part: {
    flat(i) {
      const maps = mine(i).filter((x) => x.card.id === "treasure_map_part");
      const k = maps.indexOf(i); // the count goes up as each Map Part is sold
      flat(i, 40 * ((i.owner.input.mapPartsSoldBefore ?? 0) + k), i);
    },
  },
  sealed_treasure_chest: {}, // trading phase only
  smugglers_account: { flat(i) { for (const x of others(i)) for (const u of x.units) if (u.base <= 30) flat(u, 20, i); } },
  smugglers_commission: { flat(i) { for (const x of others(i)) flat(x, x.card.era === "Pirate" ? 10 : 30, i); } },
  loot_sack: {
    conditions(i) { i.conds = [count(i.owner) >= 7]; },
    flat(i) { if (count(i.owner) >= 7) for (const x of mine(i)) flat(x, 20, i); },
  },
  smuggling_crate: { effects(i, _c, set) { for (const s of i.stored) set(s, false); } },
  pile_of_doubloons: {}, // handled by the engine: 4 units of a quarter of its base value
  trading_manifest: { flat(i) { flat(i, 50 * new Set(i.owner.input.tradedWith ?? []).size, i); } },
  customs_stamp: {
    conditions(i) { i.conds = mine(i).map((x) => weight(x) === 1 && countSet(i.owner, x.card.set) === 1); },
    mult(i) { for (const x of mine(i)) if (weight(x) === 1 && countSet(i.owner, x.card.set) === 1) mult(x, 2, i); },
  },
  trading_crate: { flat(i) { for (const s of i.stored) flat(s, 40, i); } },
  traded_cargo: {
    conditions(i) { i.conds = [!!state(i).obtainedByTrade]; },
    flat(i) { if (state(i).obtainedByTrade) flat(i, 70, i); },
  },
  trade_charter: {
    conditions(i) { i.conds = [setsSold(i.owner).length >= 3]; },
    mult(i) {
      const sets = setsSold(i.owner);
      if (sets.length < 3) return;
      const picks = choice<Record<string, string>>(i, undefined, {}, "Choose one artefact from each Set to double.");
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
  lyre: arts(["flute", "drum"]),
  flute: arts(["lyre", "drum"]),
  drum: arts(["lyre", "flute"]),
  racing_chariot: {
    conditions(i, ctx) { i.conds = [otherPlayers(i, ctx).some((p) => count(p) > count(i.owner))]; },
    flat(i) { if (i.conds[0]) flat(i, -80, i); },
  },
  hermess_sandals: {
    conditions(i) { i.conds = [!state(i).obtainedThisTurn]; },
    flat(i) { if (i.conds[0]) flat(i, -80, i); },
  },
  olympic_flame: {
    conditions(i) { i.conds = [!i.owner.input.firstTrade]; },
    flat(i) { if (i.conds[0]) flat(i, -40, i); },
  },
  victors_crown: {
    conditions(i, ctx) { i.conds = [highestMine(i, ctx).length > 0]; },
    mult(i, ctx) {
      const best = highestMine(i, ctx);
      if (!best.length) return;
      const fallback = (best.find((x) => x !== i) ?? i).uid;
      const uid = best.length > 1 ? choice<string>(i, undefined, fallback, "Choose which of your highest-base-value artefacts to double.") : best[0].uid;
      const t = best.find((x) => x.uid === uid) ?? best[0];
      mult(t, 2, i);
      mult(i, 2, i); // if the Crown is the one doubled, it is doubled twice
    },
  },
  golden_contract: {
    flat(i) { for (const x of mine(i)) if (x.active && x.automated) flat(x, 30 * x.conds.filter(Boolean).length, i); },
  },
  wine_jug: {
    conditions(i, ctx) { i.conds = otherPlayers(i, ctx).map((p) => tradedWith(i.owner, p)); },
    nextTurn(i, ctx) {
      for (const p of otherPlayers(i, ctx)) if (tradedWith(i.owner, p)) note(i, `${i.owner.id} and ${p.id} each draw 1 extra artefact.`);
    },
  },
  gold_scale: {
    conditions(i) {
      const g = groups(i.owner);
      const same = g.length === 2 && g[0].n === g[1].n;
      i.conds = [same, g.length === 2 && g.every((x) => x.era === "Ancient Greece")];
    },
    flat(i) {
      if (!i.conds[0]) return;
      for (const x of mine(i)) flat(x, i.conds[1] ? 40 : 20, i);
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
    flat(i) { for (const x of mine(i)) if (state(x).revealedThisTurn) flat(x, x.card.set === "Ninja" ? 60 : 30, i); },
  },
  shinobi_mask: {
    conditions(i) { i.conds = [!!state(i).revealedThisTurn]; },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
  },
  grappling_hook: { conditions: conds(false) }, // trading phase only; a sold Hook isn't in your reserve
  smoke_bomb: {},
  shadow_purse: { conditions: conds(false) }, // trading phase only
  spear_of_mercy: {
    mult(i) { mult(i, 3, i); },
    gold(i, ctx) {
      const value = i.owner.result.units.filter((u) => u.uid === i.uid).reduce((s, u) => s + u.value, 0);
      const least = Math.min(...ctx.players.map((p) => p.gold));
      const tied = ctx.players.filter((p) => p.gold === least);
      let who = tied.includes(i.owner) ? i.owner : tied[0];
      if (tied.length > 1 && !tied.includes(i.owner)) {
        const id = choice<string>(i, undefined, who.id, `Spear of Mercy: ${tied.map((p) => p.id).join(" and ")} are tied for least gold. Choose who gains it.`);
        who = tied.find((p) => p.id === id) ?? who;
      }
      if (value) who.result.gold.push({ source: `Spear of Mercy (${i.owner.id})`, amount: value });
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
      const most = tied.length > 1 ? choice<string>(i, undefined, tied[0], `Rearguard Banner: ${tied.join(" and ")} are tied. Choose the Set you're selling the most of.`) : tied[0];
      for (const x of mine(i)) if (x.card.set !== most) flat(x, 30, i);
    },
  },
  katana_stand: {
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
  daruma_doll: {
    flat(i) {
      const unmet = mine(i).filter((x) => x.active && x.automated).reduce((s, x) => s + x.conds.filter((c) => !c).length, 0);
      for (const x of mine(i)) flat(x, 20 * unmet, i);
    },
  },
  temple_statue: { flat(i) { flat(i, -50 * (count(i.owner) - 1), i); } },
  blessing_charm: { flat(i) { if (i.attachedTo) flat(i.attachedTo, maxKeptBase(i.owner), i); } },
  pot_of_moderation: { flat(i) { flat(i, -30 * (i.owner.input.trades ?? 0), i); } },
  balancing_stones: {
    baseOrder: 1,
    base(i) {
      const pick = choice<[string, string] | null>(i, undefined, null, "Balancing Stones: choose 2 artefacts you are selling to swap base values (or none).");
      if (!pick) return;
      const [a, b] = pick.map((uid) => mine(i).find((x) => x.uid === uid));
      if (!a || !b || a.card.id === "ankh" || b.card.id === "ankh") return; // Ankh's base value cannot change
      [a.base, b.base] = [b.base, a.base];
    },
  },
  temple_bell: {
    conditions(i) { i.conds = [count(i.owner) <= 5]; },
    flat(i) { if (i.conds[0]) for (const x of mine(i)) flat(x, maxKeptBase(i.owner), i); },
  },

  // ---------------- Aztec Empire ----------------
  obsidian_dagger: {
    destroyOrder: 1,
    destroy(i) {
      const options = i.owner.kept.filter((k) => !k.destroyed);
      if (!options.length) return;
      const uid = choice<string>(i, undefined, options[0].uid, "Obsidian Dagger: choose an artefact from your hand to destroy.");
      const t = options.find((k) => k.uid === uid) ?? options[0];
      destroyHeld(i.owner, t, "Obsidian Dagger");
      (i as Item & { daggerHit?: boolean }).daggerHit = true;
    },
    flat(i) { if ((i as Item & { daggerHit?: boolean }).daggerHit) for (const x of mine(i)) flat(x, 20, i); },
  },
  offering_bowl: {
    conditions(i) { i.conds = [handNow(i.owner).length === 0]; },
    mult(i) { if (i.conds[0]) mult(i, 3, i); },
  },
  heart_of_obsidian: { conditions: conds(false) }, // a sold Heart that isn't destroyed; the destroyed bonus is in the engine
  omen_stone: {},
  hungry_idol: { flat(i) { flat(i, 50 * i.owner.destroyedCount, i); } },
  sealed_urn: {
    conditions: conds(false), // sold, so not in your hand after the selling phase
    kept(h, p, ctx) {
      if (h.destroyed || !isLastTurn(ctx, p)) return;
      h.destroyed = true; // after the sale, so it doesn't count for Hungry Idol
      p.result.destroyed.push({ uid: h.uid, name: h.card.name, from: "hand", by: "Sealed Urn", count: 1 });
      p.result.gold.push({ source: "Sealed Urn", amount: 300 });
    },
  },
  eclipse_stone: {}, // read by isLastTurn()
  calendar_stone: {
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner)]; },
    flat(i, ctx) { flat(i, 20 * ctx.turn, i); },
    mult(i) { if (i.conds[0]) mult(i, 2, i); },
  },
  ceremonial_torch: {
    destroyOrder: 2,
    destroy(i, ctx) {
      if (!isLastTurn(ctx, i.owner)) return;
      const uids = choice<string[]>(i, undefined, [], "Ceremonial Torch: choose up to 3 artefacts from your hand to destroy (+50 each).");
      let n = 0;
      for (const uid of uids.slice(0, 3)) {
        const t = i.owner.kept.find((k) => k.uid === uid && !k.destroyed);
        if (!t) continue;
        destroyHeld(i.owner, t, "Ceremonial Torch");
        n++;
      }
      (i as Item & { torch?: number }).torch = n;
    },
    conditions(i, ctx) { i.conds = [isLastTurn(ctx, i.owner)]; },
    flat(i) { flat(i, 50 * ((i as Item & { torch?: number }).torch ?? 0), i); },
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
  jade_necklace: {
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
    nextTurn(i) {
      note(i, serpents(i.owner) >= 4 ? `${i.owner.id} draws 2 extra artefacts.` : `${i.owner.id} must destroy 2 artefacts from their hand after drawing.`);
    },
  },
  serpent_locket: {
    baseOrder: 2,
    base(i) {
      const a = i.attachedTo;
      const b = i.stored[0];
      if (!a || !b || a.destroyed || b.destroyed) return;
      if (a.card.id === "ankh" || b.card.id === "ankh") return; // Ankh's base value cannot change
      if (serpents(i.owner) >= 4) [a.base, b.base] = [a.base + b.base, b.base + a.base];
      else {
        const s = Math.min(30, a.base);
        a.base -= s;
        b.base += s;
      }
    },
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
  },
  obsidian_skull: {
    destroyOrder: 3,
    destroy(i) {
      if (serpents(i.owner) >= 4) return;
      for (const k of i.owner.kept) destroyHeld(i.owner, k, "Obsidian Skull");
    },
    conditions(i) { i.conds = [serpents(i.owner) >= 4]; },
    flat(i) { if (i.conds[0]) for (const x of others(i)) flat(x, 30, i); },
  },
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
  convincing_forgery: {}, // handled by the engine: becomes the copied card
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
function katanaEra(i: Item): string | null {
  if (!i.stored.length) return null;
  const eras = new Set(i.stored.map((s) => s.card.era));
  return eras.size === 1 ? [...eras][0] : null;
}

export const handlers: Record<string, Handler> = Object.fromEntries(
  Object.entries(h).map(([id, def]) => [id, { ...def, hash: writtenFor[id] ?? "" } as Handler]),
);
