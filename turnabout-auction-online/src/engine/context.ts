import type { Card } from "../cards/types.js";
import type { HeldCard, Modifier, PlayerInput, PlayerResult, SaleNode, Uid } from "./types.js";
import { cardLabel } from "../i18n.js";

export interface Unit {
  uid: Uid;
  item: Item;
  base: number;
  mods: Modifier[];
  fixed: boolean; // sell value cannot be modified (Ankh of Osiris)
  index: number; // 0..3 for Royal Doubloons
}

export interface Item {
  uid: Uid;
  owner: Player;
  node: SaleNode;
  printed: Card; // the card itself (Convincing Forgery stays a Forgery here)
  card: Card; // what it is in this sale (the copied card for a Forgery)
  attachedTo?: Item;
  storedIn?: Item;
  attached: Item[];
  stored: Item[];
  outer: Item; // outermost artefact, which decides the group (Two-Set Rule)
  active: boolean; // has its effects
  automated: boolean; // effect handled in code for the current card text
  destroyed: boolean;
  base: number;
  units: Unit[];
  conds: boolean[]; // every "If" on the card, true when met
  /** What its Step 2 action did (Torch of the Last Day, Sacrificial Bowl, Sacred Prayer Beads), for its sell value in Step 3. */
  did: { destroyed?: Held[]; shuffledBase?: number; target?: string };
}

export interface Held {
  uid: Uid;
  card: Card;
  destroyed: boolean;
}

export interface Player {
  input: PlayerInput;
  id: string;
  gold: number;
  items: Item[]; // every sold artefact, stored and attached included, in sale order
  keptAtReveal: Held[]; // the hand at the reveal (for the game log)
  kept: Held[]; // live: destroying from hand marks these; a card shuffled into the deck leaves it
  destroyedCount: number;
  heartsDestroyed: number;
  result: PlayerResult;
}

export interface Ctx {
  turn: number;
  lastTurn: number;
  players: Player[];
  catalog: Map<string, Card>;
  crownOfRaActive: boolean;
  /** Captain Kidd's Lost Treasures destroyed with their own ability since the start of the game */
  lostTreasures: number;
}

// ---------- helpers used by handlers ----------

export const alive = (p: Player) => p.items.filter((i) => !i.destroyed);
export const unitsOf = (p: Player) => alive(p).flatMap((i) => i.units);
export const allUnits = (ctx: Ctx) => ctx.players.flatMap(unitsOf);
/** How many artefacts an item counts as (Royal Doubloons is 4 while it has its effects). */
export const weight = (i: Item) => (i.card.id === "royal_doubloons" && i.active && i.automated ? 4 : 1);
export const count = (p: Player) => alive(p).reduce((s, i) => s + weight(i), 0);
export const countSet = (p: Player, set: string) => alive(p).filter((i) => i.card.set === set).reduce((s, i) => s + weight(i), 0);
export const serpents = (p: Player) => countSet(p, "Curse of the Serpent");
/** Priority +X / −X keyword (0 without one). */
export const priorityOf = (card: Card) => card.keywords.find((k) => k.kind === "Priority")?.value ?? 0;
/** Stored in an Imperial War Wagon that has its effect: also counts as Feudal Japan (0.4). */
export const inWarWagon = (x: Item) => {
  const w = x.storedIn;
  return !!w && w.card.id === "imperial_war_wagon" && w.active && w.automated && !w.destroyed;
};
/** Every Era an artefact counts as being from, for every card that checks Eras. */
export const erasOf = (x: Item): string[] => (inWarWagon(x) && x.card.era !== "Feudal Japan" ? [x.card.era, "Feudal Japan"] : [x.card.era]);
export const fromEra = (x: Item, era: string) => erasOf(x).includes(era);
export const isLastTurn = (ctx: Ctx, p: Player) =>
  ctx.turn === ctx.lastTurn || alive(p).some((i) => i.card.id === "eclipse_stone" && i.active && i.automated);
/** Your hand after the sale's destroy effects (ruling: hand conditions are checked after destruction). */
export const handNow = (p: Player) => p.kept.filter((h) => !h.destroyed);
export const maxKeptBase = (p: Player) => Math.max(0, ...handNow(p).map((h) => h.card.baseValue ?? 0));
export const state = (i: Item) => i.owner.input.state?.[i.uid] ?? {};

export function choice<T>(i: Item | Player, key: string | undefined, fallback: T, message: string): T {
  const p = "owner" in i ? i.owner : i;
  const k = key ?? ("owner" in i ? i.uid : p.id);
  const v = p.input.choices?.[k];
  if (v !== undefined && v !== null) return v as T; // a missing answer falls back (never trust null from a client)
  if (message && !p.result.prompts.some((x) => x.uid === k)) p.result.prompts.push({ uid: k, card: "owner" in i ? cardLabel(i.card) : "", message });
  return fallback;
}

export function flat(target: Item | Unit, value: number, source: Item | string) {
  const name = typeof source === "string" ? source : cardLabel(source.card);
  const units = "units" in target ? target.units : [target];
  for (const u of units) if (value) u.mods.push({ kind: "flat", value, source: name, ...(typeof source === "string" ? {} : { from: source.uid }) });
}

export function mult(target: Item | Unit, value: number, source: Item | string) {
  const name = typeof source === "string" ? source : cardLabel(source.card);
  const units = "units" in target ? target.units : [target];
  for (const u of units) u.mods.push({ kind: "mult", value, source: name });
}

/** Destroys a card from the hand. In Step 4 (`afterSale`) it's too late to count for this turn's sale (Devouring Idol, Heart of Obsidian). */
export function destroyHeld(p: Player, h: Held, by: string, from: "hand" | "afterSale" = "hand") {
  if (h.destroyed) return;
  h.destroyed = true;
  const n = h.card.id === "royal_doubloons" ? 4 : 1;
  if (from === "hand") {
    p.destroyedCount += n;
    if (h.card.id === "heart_of_obsidian") p.heartsDestroyed++;
  }
  p.result.destroyed.push({ uid: h.uid, name: cardLabel(h.card), from, by, count: n });
}

export function destroyItem(i: Item, by: string) {
  if (i.destroyed) return;
  i.destroyed = true;
  const n = i.card.id === "royal_doubloons" && i.active ? 4 : 1;
  i.owner.destroyedCount += n;
  if (i.card.id === "heart_of_obsidian") i.owner.heartsDestroyed++;
  i.owner.result.destroyed.push({ uid: i.uid, name: cardLabel(i.card), from: "sale", by, count: n });
}

export type { HeldCard };
