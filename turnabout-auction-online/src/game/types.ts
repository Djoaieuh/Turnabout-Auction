import type { ManualEntry, SaleNode, SellResult } from "../engine/types.js";

export type Phase = "lobby" | "draw" | "trade" | "sell" | "results" | "finished";

export interface CardInst {
  uid: string;
  card: string; // card id
}

export interface CardHistory {
  obtainedTurn: number;
  byTrade: boolean;
  revealedTurn?: number; // moved from reserve to display
}

export interface SaleFacts {
  firstTrade: boolean;
  tradedWith: string[]; // seats
  trades: number;
}

export interface PlayerState {
  seat: string;
  name: string;
  gold: number;
  reserve: CardInst[];
  display: CardInst[];
  drawn: CardInst[]; // drawn this turn, waiting to be placed
  pendingReserve: string[] | null; // chosen placement, applied when everyone is ready
  placed: boolean;
  doneTrading: boolean;
  sale: SaleNode[];
  facts: SaleFacts;
  locked: boolean;
  /** Choices made in secret with the sale, before unveiling (Obsidian Dagger, Torch of the Last Day, Yin-Yang Medallion), by card uid. */
  secret: Record<string, unknown>;
  /** Choices made once the sales are unveiled (Eye of Ra, the order of your On unveiling effects, Lens of Ra ties, "of your choice"…). */
  choices: Record<string, unknown>;
  manual: Record<string, ManualEntry>;
  confirmed: boolean;
  history: Record<string, CardHistory>;
  mapPartsSold: number;
  destroyedThisTurn: number;
  /** Necklace of Quetzalcoatl: artefacts to destroy from the hand at the end of this turn's draw phase. */
  owesDestroy: number;
  /** Something this player has to answer before going on (a card ability, Necklace of Quetzalcoatl...). */
  pending: Pending[];
  /** Whole-game counters for the end screen. */
  stats: { trades: number; bestSale: number; bestSaleTurn: number };
}

/** A question the game is waiting on one player to answer. */
export type Pending =
  | { id: string; kind: "place"; source: string; cards: CardInst[] } // source: id of the card that caused it. New cards: choose reserve or display for each
  | { id: string; kind: "keepOne"; source: string; cards: CardInst[] } // Omen Stone: keep 1 on display, destroy the rest
  | { id: string; kind: "revealOne"; source: string; by: string } // Spymaster's Mirror: reveal one of your reserve
  | { id: string; kind: "destroy"; source: string; count: number }; // Necklace of Quetzalcoatl: destroy N from your hand

/** What one side of a trade hands over. Reserve cards go face down. */
export interface OfferGive { display: string[]; reserve: string[]; gold: number }
/** What the proposer asks for: cards from the other player's display, and gold. Reserve cards can be offered face down but never asked for. */
export interface OfferAsk { display: string[]; gold: number }

export interface Offer {
  id: string;
  turn: number;
  from: string;
  to: string;
  give: OfferGive;
  ask: OfferAsk;
  note: string;
  status: "open" | "accepted" | "declined" | "cancelled" | "void";
  reason?: string;
  reasonFr?: string;
  counterOf?: string;
  at: string;
}

/** A completed trade, as everyone at the table saw it. Face-down cards are only counted. */
export interface TradeRecord {
  n: number;
  turn: number;
  a: string;
  b: string;
  aGave: { display: CardInst[]; faceDown: number; gold: number };
  bGave: { display: CardInst[]; faceDown: number; gold: number };
  first: boolean;
  commission: number;
  at: string;
}

/** Effects from last turn's sales that change this turn's draw. */
export interface NextTurnDraw {
  extra: Record<string, number>;
  none: Record<string, boolean>;
  exactly: number | null;
  destroyAfterDraw: Record<string, number>;
}

export interface LogEntry {
  n: number;
  turn: number;
  phase: Phase;
  seat?: string;
  kind: "game" | "manual" | "chat";
  /** English; `fr` is the same entry in French (missing in games saved before French). */
  text: string;
  fr?: string;
  at: string;
}

/**
 * One thing that happened, recorded for analysis (exported when the game is over). Unlike the log
 * it's structured and complete: card ids, seats, and hidden information such as face-down cards.
 * Never sent to players during a game.
 */
export interface GameEvent {
  n: number;
  at: string;
  turn: number;
  phase: Phase;
  type:
    | "game_start" | "turn_start" | "placed" | "revealed" | "displayed_and_destroyed"
    | "offer" | "offer_closed" | "trade" | "ability" | "answered"
    | "sale" | "manual" | "chat" | "game_end" | "forced_ready";
  seat?: string;
  data: Record<string, unknown>;
}

export interface TurnRecord {
  turn: number;
  sales: Record<string, { cards: string[]; lines: string[]; linesFr?: string[]; saleTotal: number; total: number }>;
  goldAfter: Record<string, number>;
}

export interface Seat {
  seat: string;
  name: string;
  token: string; // secret, never sent to other players
  /** Watches instead of playing (only the game's owner can, for now). */
  spectator?: boolean;
}

export interface GameState {
  id: string;
  version: string | null;
  createdAt: string;
  phase: Phase;
  turn: number;
  lastTurn: number;
  host: string;
  seats: Seat[];
  eras: string[];
  deck: CardInst[];
  discard: CardInst[];
  players: Record<string, PlayerState>;
  turns: TurnRecord[];
  winners: string[];
  log: LogEntry[];
  nextUid: number;
  offers: Offer[];
  trades: TradeRecord[];
  nextDraw: NextTurnDraw;
  /** Every placement is applied and the draw phase is ending: waiting for Necklace of Quetzalcoatl destroys. */
  drawEnding?: boolean;
  /** Who made the first trade this turn, and the commission each got (Shadow Purse can take it). */
  firstTrade: { a: string; b: string; amount: number; stolenBy?: string } | null;
  /** "from>to" → epoch ms until which `from` can't propose to `to`, set when `to` declines an offer from `from`. */
  offerBlocks: Record<string, number>;
  /** Structured record of the game for analysis (see GameEvent). */
  events: GameEvent[];
}

export type ManualTool =
  | { kind: "gold"; amount: number } // from or to the bank
  | { kind: "giveGold"; to: string; amount: number }
  | { kind: "giveCard"; uid: string; to: string; faceDown: boolean }
  | { kind: "moveCard"; uid: string; to: "reserve" | "display" }
  | { kind: "destroy"; uid: string }
  | { kind: "drawExtra"; to: "reserve" | "display" }
  | { kind: "takeFromDiscard"; uid: string; to: "reserve" | "display" };

export type Action =
  | { type: "setEras"; eras: string[] }
  | { type: "start" }
  | { type: "place"; reserve: string[] }
  | { type: "unplace" }
  | { type: "reveal"; uid: string }
  | { type: "doneTrading"; done: boolean }
  | { type: "setSale"; sale: SaleNode[]; facts?: SaleFacts; secret?: Record<string, unknown> }
  | { type: "lock"; locked: boolean }
  | { type: "setChoices"; choices: Record<string, unknown>; manual: Record<string, ManualEntry> }
  | { type: "confirm"; confirmed: boolean }
  | { type: "forceReady" } // host only: unsticks a game (default answers, everyone ready for this phase)
  | { type: "manual"; tool: ManualTool; reason: string }
  | { type: "chat"; text: string }
  | { type: "offer"; to: string; give: OfferGive; ask: OfferAsk; note?: string; counterOf?: string }
  | { type: "cancelOffer"; id: string }
  | { type: "declineOffer"; id: string }
  | { type: "acceptOffer"; id: string }
  | { type: "ability"; uid: string; target?: string }
  | { type: "resolve"; id: string; reserve?: string[]; uid?: string; uids?: string[] }
  | { type: "rematch" }
  | { type: "spectate"; on: boolean };

/** What one player is allowed to see. */
export interface PlayerView {
  id: string;
  version: string | null;
  phase: Phase;
  turn: number;
  lastTurn: number;
  host: string;
  me: string;
  eras: string[];
  allEras: { era: string; sets: string[] }[];
  deckCount: number;
  discard: CardInst[];
  players: PublicPlayer[];
  mine: PlayerState;
  results: SellResult | null; // during "results"
  /** The same results with the explanations in French. */
  resultsFr: SellResult | null;
  sales: Record<string, SaleNode[]> | null; // revealed sales, during "results"
  turns: TurnRecord[];
  winners: string[];
  log: LogEntry[];
  connected: string[];
  /** Offers you made or received. Face-down cards someone offers you are only counted. */
  offers: OfferView[];
  trades: TradeRecord[];
  firstTrade: GameState["firstTrade"];
  /** Milliseconds until you may propose to each player again after they declined you (only players you're blocked from). */
  offerCooldown: Record<string, number>;
  /** People watching instead of playing. */
  spectators: { seat: string; name: string }[];
  /** True when you're watching: you get everyone's full state in `everyone`, and every offer in `offers`. */
  spectating: boolean;
  /** Spectators only: every player's full state, hidden cards included. */
  everyone?: PlayerState[];
}

export interface OfferView extends Omit<Offer, "give"> {
  give: { display: string[]; reserve: string[]; reserveCount: number; gold: number };
}

export interface PublicPlayer {
  seat: string;
  name: string;
  gold: number;
  display: CardInst[];
  reserveCount: number;
  drawnCount: number;
  placed: boolean;
  doneTrading: boolean;
  locked: boolean;
  confirmed: boolean;
  pending: number;
  stats: PlayerState["stats"];
}
