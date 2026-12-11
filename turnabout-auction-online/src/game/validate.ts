import type { Card } from "../cards/types.js";
import type { SaleNode } from "../engine/types.js";
import { attachLabel, cardLabel, L, setLabel } from "../i18n.js";

export function walkSale(nodes: SaleNode[], parent?: SaleNode, how?: "attached" | "stored"): { node: SaleNode; parent?: SaleNode; how?: "attached" | "stored" }[] {
  return nodes.flatMap((n) => [{ node: n, parent, how }, ...walkSale(n.attached ?? [], n, "attached"), ...walkSale(n.stored ?? [], n, "stored")]);
}

export const containerSize = (c: Card) => c.keywords.find((k) => k.kind === "Container")?.size ?? 0;
export function attachmentTarget(c: Card): string | null {
  const k = c.keywords.find((k) => k.kind === "Attachment");
  return k && k.kind === "Attachment" ? k.target : null;
}
/** `alsoEras`: Eras the target also counts as (an artefact stored in an Imperial War Wagon is Feudal Japan too). */
export function canAttachTo(attachment: Card, target: Card, alsoEras: string[] = []): boolean {
  const t = attachmentTarget(attachment);
  return !!t && (t === "Any" || t === target.era || alsoEras.includes(t) || t === target.set);
}

/** Extra Eras a node counts as in this sale: stored in an Imperial War Wagon, it's Feudal Japan too. */
export function extraEras(n: SaleNode, sale: SaleNode[]): string[] {
  const holder = walkSale(sale).find((w) => w.node.uid === n.uid && w.how === "stored")?.parent;
  return holder?.card === "imperial_war_wagon" ? ["Feudal Japan"] : [];
}

/** The card an artefact counts as in this sale (a Forgery counts as what it copies). */
export function effectiveCard(n: SaleNode, sale: SaleNode[], catalog: Map<string, Card>): Card {
  if (n.card === "convincing_forgery" && n.copies) {
    const t = walkSale(sale).find((w) => w.node.uid === n.copies)?.node;
    if (t && t.card !== "convincing_forgery") return catalog.get(t.card)!;
  }
  return catalog.get(n.card)!;
}

/** Everything wrong with how a sale is set up (Step 1 of the sell phase), in the current language. Empty = valid. */
export function saleProblems(sale: SaleNode[], catalog: Map<string, Card>): string[] {
  const out: string[] = [];
  const all = walkSale(sale);
  const seen = new Set<string>();
  for (const { node } of all) {
    if (!catalog.has(node.card)) out.push(L(`Unknown card "${node.card}".`, `Carte inconnue « ${node.card} ».`));
    if (seen.has(node.uid)) out.push(L("The same artefact is in the sale twice.", "Le même artéfact est deux fois dans la vente."));
    seen.add(node.uid);
  }
  if (out.length) return out;
  const outerSets = new Set(sale.map((n) => effectiveCard(n, sale, catalog).set));
  if (outerSets.size > 2) out.push(L(`Two-Set Rule: this sale has artefacts from ${outerSets.size} Sets (${[...outerSets].join(", ")}). Store or attach some, or take them out.`, `Règle des deux collections : cette vente contient des artéfacts de ${outerSets.size} collections (${[...outerSets].map((x) => setLabel(x)).join(", ")}). Stockez-en ou attachez-en, ou retirez-les.`));
  for (const { node, parent, how } of all) {
    const c = catalog.get(node.card)!;
    if (how === "attached" && parent) {
      const target = effectiveCard(parent, sale, catalog);
      if (!attachmentTarget(c)) out.push(L(`${c.name} has no Attachment keyword, so it can't be attached.`, `${cardLabel(c)} n'a pas le mot-clé Accessoire, il ne peut donc pas être attaché.`));
      else if (!canAttachTo(c, target, extraEras(parent, sale))) out.push(L(`${c.name} (Attachment: ${attachmentTarget(c)}) can't be attached to ${target.name}.`, `${cardLabel(c)} (Accessoire : ${attachLabel(attachmentTarget(c)!)}) ne peut pas être attaché à ${cardLabel(target)}.`));
    }
    const eff = effectiveCard(node, sale, catalog);
    const stored = node.stored?.length ?? 0;
    if (stored > containerSize(eff)) out.push(L(`${eff.name} holds ${containerSize(eff)}, not ${stored}.`, `${cardLabel(eff)} contient ${containerSize(eff)} artéfact${containerSize(eff) > 1 ? "s" : ""}, pas ${stored}.`));
    if (how === "stored" && parent && containerSize(eff) > 0) {
      const holder = effectiveCard(parent, sale, catalog);
      out.push(L(`${eff.name} is a container, so it can't be stored inside ${holder.name}.`, `${cardLabel(eff)} est un réceptacle : il ne peut pas être stocké dans ${cardLabel(holder)}.`));
    }
    if ((node.attached?.length ?? 0) > 1) out.push(L(`${eff.name} can only have 1 attachment.`, `${cardLabel(eff)} ne peut avoir qu'un seul accessoire.`));
    if (eff.id === "captains_trophy_chest") {
      const eras = new Set((node.stored ?? []).map((x) => catalog.get(x.card)?.era).filter((e): e is string => !!e && e !== "Pirate"));
      if (eras.size < 3) out.push(L(`${eff.name} can only be sold with artefacts from 3 different Eras inside it (not Pirate).`, `${cardLabel(eff)} ne peut être vendu que s'il contient des artéfacts de 3 époques différentes (autres que Pirate).`));
    }
    if (node.card === "convincing_forgery") {
      const t = all.find((w) => w.node.uid === node.copies)?.node;
      if (!t) out.push(L(`${c.name}: choose an artefact in this sale for it to copy.`, `${cardLabel(c)} : choisissez un artéfact de cette vente à copier.`));
      else if (t.card === "convincing_forgery") out.push(L(`${c.name} can't copy another Forgery.`, `${cardLabel(c)} ne peut pas copier un autre ${cardLabel(c)}.`));
    }
  }
  return out;
}
