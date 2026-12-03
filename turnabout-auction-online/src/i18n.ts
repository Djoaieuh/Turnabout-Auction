// English and French wording, shared by the game server, the sell engine and the web pages.
// French follows Joe's glossary (vault: Localization.md): artéfact, vitrine, réserve, époque,
// collection, valeur de vente; "vous" throughout.
//
// Text that the server or the engine writes is written in the language that is "current" while
// it runs: wrap each sentence as L("English", "Français") and build it twice with both().
import type { Card } from "./cards/types.js";

export type Lang = "en" | "fr";
/** A sentence in both languages. */
export interface Bi { en: string; fr: string }

let current: Lang = "en";
/** The language being written right now. */
export const lang = () => current;
/** The English or the French wording, for the language being written right now. */
export const L = (en: string, fr: string) => (current === "fr" ? fr : en);
/** Runs f with `l` as the current language. */
export function inLang<T>(l: Lang, f: () => T): T {
  const prev = current;
  current = l;
  try { return f(); } finally { current = prev; }
}
/** Builds a sentence in both languages. */
export const both = (f: () => string): Bi => ({ en: inLang("en", f), fr: inLang("fr", f) });
/** The wording of a Bi (or a plain string, from before the game had French) in a language. */
export const pick = (t: Bi | string | undefined, l: Lang): string => (t === undefined ? "" : typeof t === "string" ? t : t[l] || t.en);

/** A number written the way each language writes it (1,070 / 1 070). */
export const num = (n: number, l: Lang = current) => n.toLocaleString(l === "fr" ? "fr-FR" : "en-US");
/** "1 artefact" / "3 artefacts" style plurals: pick the singular or plural wording. */
export const plural = (n: number, one: string, many: string) => (Math.abs(n) === 1 ? one : many);

// ---- names from the glossary ----

export const SET_FR: Record<string, string> = {
  Cleopatra: "Cléopâtre", "Mummy's Curse": "Malédiction de la Momie", "God of the Sun": "Dieu du Soleil",
  "Captain Kidd's Treasure": "Trésor du Capitaine Kidd", "Black Market": "Marché Noir", "Royal Trading Company": "Compagnie Royale de Commerce",
  "The Arts": "Les Arts", "Olympic Games": "Jeux Olympiques", "Greek Marketplace": "Marché Grec",
  Ninja: "Ninja", Samurai: "Samouraï", Monk: "Moine",
  "Hunger of the Gods": "Faim des Dieux", "The Final Eclipse": "L'Éclipse Finale", "Curse of the Serpent": "Malédiction du Serpent",
};
export const ERA_FR: Record<string, string> = {
  Egyptian: "Égyptienne", Pirate: "Pirate", "Ancient Greece": "de la Grèce Antique", "Feudal Japan": "du Japon Féodal", "Aztec Empire": "de l'Empire Aztèque",
};

/** "Egyptian" / "Époque Égyptienne" */
export const eraLabel = (era: string, l: Lang = current) => (l === "fr" ? `Époque ${ERA_FR[era] ?? era}` : era);
/** "Cleopatra" / "Cléopâtre" */
export const setLabel = (set: string, l: Lang = current) =>
  set === "N/A" ? (l === "fr" ? "Sans Collection" : "No Set") : l === "fr" ? SET_FR[set] ?? set : set;
/** A card's name in a language (falls back to English when there's no French name yet). */
export const cardLabel = (c: Pick<Card, "name" | "fr">, l: Lang = current) => (l === "fr" && c.fr?.name ? c.fr.name : c.name);

const ERA_ADJ_FR: Record<string, string> = { Egyptian: "Égyptien", Pirate: "Pirate", "Ancient Greece": "Grec", "Feudal Japan": "Japonais", "Aztec Empire": "Aztèque" };
/** What an Attachment keyword names: "Any", an Era or a Set ("Tous", "Égyptien", "Dieu du Soleil"). */
export const attachLabel = (target: string, l: Lang = current) =>
  l !== "fr" ? target : target === "Any" ? "Tous" : ERA_ADJ_FR[target] ?? SET_FR[target] ?? target;
