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
  choices: Record<string, unknown>;
  manual: Record<string, ManualEntry>;
  confirmed: boolean;
  history: Record<string, CardHistory>;
  mapPartsSold: number;
  destroyedThisTurn: number;
}

export interface LogEntry {
  n: number;
  turn: number;
  phase: Phase;
  seat?: string;
  kind: "game" | "manual" | "chat";
  text: string;
  at: string;
}

export interface TurnRecord {
  turn: number;
  sales: Record<string, { cards: string[]; lines: string[]; saleTotal: number; total: number }>;
  goldAfter: Record<string, number>;
}

export interface Seat {
  seat: string;
  name: string;
  token: string; // secret, never sent to other players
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
  | { type: "setSale"; sale: SaleNode[]; facts: SaleFacts }
  | { type: "lock"; locked: boolean }
  | { type: "setChoices"; choices: Record<string, unknown>; manual: Record<string, ManualEntry> }
  | { type: "confirm"; confirmed: boolean }
  | { type: "manual"; tool: ManualTool; reason: string }
  | { type: "chat"; text: string };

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
  sales: Record<string, SaleNode[]> | null; // revealed sales, during "results"
  turns: TurnRecord[];
  winners: string[];
  log: LogEntry[];
  connected: string[];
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
}
