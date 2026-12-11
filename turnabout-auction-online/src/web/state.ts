import type { Card } from "../cards/types.js";
import type { CardState, ManualEntry, PlayerInput, SaleNode, SellInput } from "../engine/types.js";
import { attachLabel, cardLabel, L, setLabel } from "../i18n.js";

export interface UINode {
  uid: string;
  card: string;
  copies?: string;
  attached: UINode[];
  stored: UINode[];
  flags: CardState;
}

export interface UIPlayer {
  id: string; // also the player's name
  gold: number;
  sale: UINode[];
  kept: { uid: string; card: string }[];
  firstTrade: boolean;
  tradedWith: string[];
  trades: number;
  destroyedBefore: number;
  choices: Record<string, unknown>;
  manual: Record<string, ManualEntry>;
}

export interface UIState {
  turn: number;
  lang: "en" | "fr";
  players: UIPlayer[];
  /** Captain Kidd's Lost Treasures destroyed with their ability so far (every player's). */
  lostTreasures?: number;
}

let counter = 0;
export const newUid = () => `u${Date.now().toString(36)}${(counter++).toString(36)}`;

export const newNode = (card: string): UINode => ({ uid: newUid(), card, attached: [], stored: [], flags: {} });

export const newPlayer = (id: string): UIPlayer => ({
  id, gold: 200, sale: [], kept: [], firstTrade: false, tradedWith: [], trades: 0,
  destroyedBefore: 0, choices: {}, manual: {},
});

export const initialState = (lang: "en" | "fr" = "en"): UIState => ({ turn: 1, lang, players: [newPlayer(lang === "fr" ? "Vous" : "You")] });

export function toSellInput(s: UIState): SellInput {
  const node = (n: UINode): SaleNode => ({
    uid: n.uid, card: n.card, copies: n.copies, attached: n.attached.map(node), stored: n.stored.map(node),
  });
  const flags = (nodes: UINode[], out: Record<string, CardState>) => {
    for (const n of nodes) {
      out[n.uid] = n.flags;
      flags(n.attached, out);
      flags(n.stored, out);
    }
    return out;
  };
  return {
    turn: s.turn,
    lostTreasures: s.lostTreasures ?? 0,
    players: s.players.map((p): PlayerInput => ({
      id: p.id, gold: p.gold, sale: p.sale.map(node), kept: p.kept, firstTrade: p.firstTrade,
      tradedWith: p.tradedWith, trades: p.trades,
      destroyedBefore: p.destroyedBefore, state: flags(p.sale, {}), choices: p.choices, manual: p.manual,
    })),
  };
}

/** Every node of a sale, depth first, with its parent. */
export function walk(nodes: UINode[], parent?: UINode, how?: "attached" | "stored"): { node: UINode; parent?: UINode; how?: "attached" | "stored" }[] {
  return nodes.flatMap((n) => [{ node: n, parent, how }, ...walk(n.attached, n, "attached"), ...walk(n.stored, n, "stored")]);
}

export function mapNodes(nodes: UINode[], f: (n: UINode) => UINode | null): UINode[] {
  return nodes.flatMap((n) => {
    const m = f(n);
    if (!m) return [];
    return [{ ...m, attached: mapNodes(m.attached, f), stored: mapNodes(m.stored, f) }];
  });
}

/** The card an item counts as (a Forgery counts as what it copies). */
export function effectiveCard(n: UINode, all: UINode[], catalog: Map<string, Card>): Card {
  if (n.card === "convincing_forgery" && n.copies) {
    const t = walk(all).find((w) => w.node.uid === n.copies)?.node;
    if (t && t.card !== "convincing_forgery") return catalog.get(t.card)!;
  }
  return catalog.get(n.card)!;
}

export function containerSize(c: Card): number {
  return c.keywords.find((k) => k.kind === "Container")?.size ?? 0;
}
export function attachmentTarget(c: Card): string | null {
  const k = c.keywords.find((k) => k.kind === "Attachment");
  return k && k.kind === "Attachment" ? k.target : null;
}
/** `inWagon`: the target is stored in an Imperial War Wagon, so it's Feudal Japan too. */
export function canAttachTo(attachment: Card, target: Card, inWagon = false): boolean {
  const t = attachmentTarget(attachment);
  if (!t) return false;
  return t === "Any" || t === target.era || (inWagon && t === "Feudal Japan") || t === target.set;
}

/** Problems with how the sale is set up (Two-Set Rule, keywords). */
export function saleProblems(p: UIPlayer, catalog: Map<string, Card>): string[] {
  const out: string[] = [];
  const outerSets = new Set(p.sale.map((n) => effectiveCard(n, p.sale, catalog).set));
  if (outerSets.size > 2) out.push(L(`Two-Set Rule: this sale has artefacts from ${outerSets.size} Sets (${[...outerSets].join(", ")}). Store or attach some, or remove them.`, `Règle des deux collections : cette vente contient des artéfacts de ${outerSets.size} collections (${[...outerSets].map((x) => setLabel(x)).join(", ")}). Stockez-en ou attachez-en, ou retirez-les.`));
  for (const { node, parent, how } of walk(p.sale)) {
    const c = catalog.get(node.card)!;
    if (how === "attached" && parent) {
      const target = effectiveCard(parent, p.sale, catalog);
      const inWagon = walk(p.sale).some((w) => w.node.uid === parent.uid && w.how === "stored" && w.parent?.card === "imperial_war_wagon");
      if (!attachmentTarget(c)) out.push(L(`${c.name} has no Attachment keyword, so it can't be attached.`, `${cardLabel(c)} n'a pas le mot-clé Accessoire, il ne peut donc pas être attaché.`));
      else if (!canAttachTo(c, target, inWagon)) out.push(L(`${c.name} (Attachment: ${attachmentTarget(c)}) can't be attached to ${target.name}.`, `${cardLabel(c)} (Accessoire : ${attachLabel(attachmentTarget(c)!)}) ne peut pas être attaché à ${cardLabel(target)}.`));
    }
    if (how === "stored" && containerSize(effectiveCard(node, p.sale, catalog)) > 0) out.push(L(`${c.name} is a container, so it can't be stored inside another artefact.`, `${cardLabel(c)} est un réceptacle : il ne peut pas être stocké dans un autre artéfact.`));
    if (node.attached.length > 1) out.push(L(`${c.name} can only have 1 attachment.`, `${cardLabel(c)} ne peut avoir qu'un seul accessoire.`));
    if (node.stored.length > containerSize(c)) out.push(L(`${c.name} holds ${containerSize(c)}, not ${node.stored.length}.`, `${cardLabel(c)} contient ${containerSize(c)} artéfact${containerSize(c) > 1 ? "s" : ""}, pas ${node.stored.length}.`));
    if (c.id === "captains_trophy_chest" && new Set(node.stored.map((x) => catalog.get(x.card)?.era).filter((e) => e && e !== "Pirate")).size < 3)
      out.push(L(`${c.name} can only be sold with artefacts from 3 different Eras inside it (not Pirate).`, `${cardLabel(c)} ne peut être vendu que s'il contient des artéfacts de 3 époques différentes (autres que Pirate).`));
  }
  return out;
}

// ---- Share a sale through the address bar ----
export function encodeState(s: UIState): string {
  return btoa(unescape(encodeURIComponent(JSON.stringify(s))));
}
export function decodeState(hash: string): UIState | null {
  try {
    const s = JSON.parse(decodeURIComponent(escape(atob(hash))));
    return s && Array.isArray(s.players) ? (s as UIState) : null;
  } catch {
    return null;
  }
}
