import type { Card } from "../cards/types.js";

export type Uid = string;

/** One artefact put down for sale, with what's attached to it and stored inside it. */
export interface SaleNode {
  uid: Uid;
  card: string; // card id
  copies?: Uid; // Convincing Forgery: uid of the artefact it copies (in the same sale)
  attached?: SaleNode[];
  stored?: SaleNode[];
}

export interface HeldCard {
  uid: Uid;
  card: string;
}

export interface CardState {
  obtainedThisTurn?: boolean;
  obtainedByTrade?: boolean;
  revealedThisTurn?: boolean;
}

/** Effect typed in by hand for a card the app doesn't automate (or whose text changed). */
export interface ManualEntry {
  flat?: number; // added to this artefact
  mult?: number; // multiplies this artefact
  gold?: number; // gold for the selling player
  note?: string;
}

export interface PlayerInput {
  id: string;
  /** Gold at the reveal, before anyone is paid. */
  gold: number;
  sale: SaleNode[];
  /** What the player kept (their hand at the reveal). */
  kept?: HeldCard[];
  firstTrade?: boolean;
  /** Players traded with this turn (one entry per player). */
  tradedWith?: string[];
  /** Number of trades taken part in this turn. */
  trades?: number;
  mapPartsSoldBefore?: number;
  /** Own artefacts destroyed earlier this turn (trading phase, Necklace of Quetzalcoatl…). */
  destroyedBefore?: number;
  state?: Record<Uid, CardState>;
  /** Answers to "of your choice", keyed by the uid of the card asking (see handlers). Choices made before unveiling
   * (Obsidian Dagger, Torch of the Last Day: uids from the hand; Yin-Yang Medallion: 2 sold uids) and on unveiling
   * (`eye:<Eye of Ra uid>`, `unveilOrder`: own On-unveiling cards in order) and in Step 3 (`lens:<Lens uid>`…) all go here. */
  choices?: Record<string, unknown>;
  manual?: Record<Uid, ManualEntry>;
}

export interface SellInput {
  turn: number;
  lastTurn?: number; // 5
  players: PlayerInput[];
}

export interface Modifier {
  kind: "flat" | "mult";
  value: number;
  source: string;
  /** uid of the artefact that gave it (Cleopatra's Jewelry Box only counts gains from other artefacts) */
  from?: string;
}

export interface UnitResult {
  uid: Uid;
  name: string;
  base: number;
  mods: Modifier[];
  fixed: boolean;
  value: number;
  line: string;
}

export interface PlayerResult {
  id: string;
  units: UnitResult[];
  saleTotal: number;
  /** Set when Serpent's Eye capped the sale. */
  cappedFrom?: number;
  /** Gold besides the sale; `afterSale` once every player has been paid (Spear of Mercy, Emperor's Sealed Urn). */
  gold: { source: string; amount: number; afterSale?: boolean }[];
  total: number;
  /** `setAside`: chosen from the hand before unveiling (Dagger, Torch) and destroyed during the sale. */
  destroyed: { uid: Uid; name: string; from: "hand" | "sale" | "setAside"; by: string; count: number }[];
  nextTurn: { source: string; effect: string; draw?: NextDrawEffect[] }[];
  prompts: { uid: Uid; card: string; message: string }[];
  manual: { uid: Uid; card: string; status: Card["status"] }[];
}

/** What a next-turn effect does to the draw, for the table to apply it. */
export interface NextDrawEffect { player: string; extra?: number; none?: boolean; exactly?: number; destroy?: number }

export interface SellResult {
  players: PlayerResult[];
}
