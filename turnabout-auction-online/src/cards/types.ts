export const NO_ERA = "N/A";

export type Keyword =
  | { kind: "Attachment"; target: string } // "Any", an Era adjective/name, or a Set name
  | { kind: "Container"; size: number }
  | { kind: "Priority"; value: number }; // "Priority +1" (Step 2: Actions), "Priority −2" (Step 4: After the sale)

export interface Card {
  /** Stable id from the English name, e.g. "serpent_locket". Also the art file name. */
  id: string;
  name: string;
  order: number;
  era: string; // "N/A" for no-Era cards
  set: string; // "N/A" for no-Era cards
  baseValue: number | null; // null = N/A (Convincing Forgery)
  copies: number;
  keywordRaw: string;
  keywords: Keyword[];
  text: string;
  fr: { name: string; keyword: string; text: string };
  /** Hash of the English text + keyword, compared with the hash a handler was written for. */
  textHash: string;
  status: "automated" | "manual" | "outdated";
  art: { en: string | null; fr: string | null };
  /** Path of the source note, relative to the card folder. */
  source: string;
}

export interface ImportIssue {
  level: "error" | "warning";
  card?: string;
  message: string;
}

export interface ImportResult {
  cards: Card[];
  issues: ImportIssue[];
  deck: { era: string; sets: string[]; cards: number; copies: number }[];
}
