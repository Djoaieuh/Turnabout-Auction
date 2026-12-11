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
  /** Drawn by this player this turn (not received in a trade): Golden Buddha. */
  drawnThisTurn?: boolean;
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
  /** Own artefacts destroyed earlier this turn (trading phase, Necklace of Quetzalcoatl…). */
  destroyedBefore?: number;
  state?: Record<Uid, CardState>;
  /** Answers to "of your choice", keyed by the uid of the card asking (see handlers). Step 2 priority actions
   * (`eye:<Eye of Ra uid>`; Torch of the Last Day `{ drew, destroy }`; Sacrificial Bowl: up to 2 hand uids; Sacred Prayer
   * Beads `{ uid, card }`; Yin-Yang Medallion: 2 sold uids; Cleopatra's Pearls: a sold uid; `actionOrder`: the keys in the
   * order this player did them) and Step 3 choices (`lens:<Lens uid>`…) all go here. */
  choices?: Record<string, unknown>;
  manual?: Record<Uid, ManualEntry>;
}

export interface SellInput {
  turn: number;
  lastTurn?: number; // 5
  players: PlayerInput[];
  /** Captain Kidd's Lost Treasures destroyed with their own ability since the start of the game (every player's). */
  lostTreasures?: number;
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
  /** Gold besides the sale; `afterSale` once every player has been paid, at that `priority` (Urn −1, Spear −2). */
  gold: { source: string; amount: number; afterSale?: boolean; priority?: number }[];
  total: number;
  /** `afterSale`: destroyed from the hand in Step 4 (Obsidian Skull, Emperor's Sealed Urn): too late to count this turn. */
  destroyed: { uid: Uid; name: string; from: "hand" | "sale" | "afterSale"; by: string; count: number }[];
  nextTurn: { source: string; effect: string; draw?: NextDrawEffect[] }[];
  prompts: { uid: Uid; card: string; message: string }[];
  /** Step 2 priority actions this player has to do: their own Priority +X cards, and every Eye of Ra on the table.
   * `key` is where the answer goes in `choices`; `done` once answered. */
  actions: StepAction[];
  manual: { uid: Uid; card: string; status: Card["status"] }[];
}

export interface StepAction {
  key: string;
  /** uid of the card asking (the Eye of Ra for an Eye's question, which may be another player's) */
  uid: Uid;
  card: string; // card id
  owner: string; // player who owns the card
  priority: number;
  kind: "eye" | "torch" | "bowl" | "beads" | "yinyang" | "pearls";
  done: boolean;
}

/** What a next-turn effect does to the draw, for the table to apply it. */
export interface NextDrawEffect { player: string; extra?: number; none?: boolean; exactly?: number; destroy?: number }

export interface SellResult {
  players: PlayerResult[];
}
