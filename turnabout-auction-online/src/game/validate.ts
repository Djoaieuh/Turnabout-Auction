import type { Card } from "../cards/types.js";
import type { SaleNode } from "../engine/types.js";

export function walkSale(nodes: SaleNode[], parent?: SaleNode, how?: "attached" | "stored"): { node: SaleNode; parent?: SaleNode; how?: "attached" | "stored" }[] {
  return nodes.flatMap((n) => [{ node: n, parent, how }, ...walkSale(n.attached ?? [], n, "attached"), ...walkSale(n.stored ?? [], n, "stored")]);
}

export const containerSize = (c: Card) => c.keywords.find((k) => k.kind === "Container")?.size ?? 0;
export function attachmentTarget(c: Card): string | null {
  const k = c.keywords.find((k) => k.kind === "Attachment");
  return k && k.kind === "Attachment" ? k.target : null;
}
export function canAttachTo(attachment: Card, target: Card): boolean {
  const t = attachmentTarget(attachment);
  return !!t && (t === "Any" || t === target.era || t === target.set);
}

/** The card an artefact counts as in this sale (a Forgery counts as what it copies). */
export function effectiveCard(n: SaleNode, sale: SaleNode[], catalog: Map<string, Card>): Card {
  if (n.card === "convincing_forgery" && n.copies) {
    const t = walkSale(sale).find((w) => w.node.uid === n.copies)?.node;
    if (t && t.card !== "convincing_forgery") return catalog.get(t.card)!;
  }
  return catalog.get(n.card)!;
}

/** Everything wrong with how a sale is set up (Step 1 of the sell phase). Empty = valid. */
export function saleProblems(sale: SaleNode[], catalog: Map<string, Card>): string[] {
  const out: string[] = [];
  const all = walkSale(sale);
  const seen = new Set<string>();
  for (const { node } of all) {
    if (!catalog.has(node.card)) out.push(`Unknown card "${node.card}".`);
    if (seen.has(node.uid)) out.push("The same artefact is in the sale twice.");
    seen.add(node.uid);
  }
  if (out.length) return out;
  const outerSets = new Set(sale.map((n) => effectiveCard(n, sale, catalog).set));
  if (outerSets.size > 2) out.push(`Two-Set Rule: this sale has artefacts from ${outerSets.size} Sets (${[...outerSets].join(", ")}). Store or attach some, or take them out.`);
  for (const { node, parent, how } of all) {
    const c = catalog.get(node.card)!;
    if (how === "attached" && parent) {
      const target = effectiveCard(parent, sale, catalog);
      if (!attachmentTarget(c)) out.push(`${c.name} has no Attachment keyword, so it can't be attached.`);
      else if (!canAttachTo(c, target)) out.push(`${c.name} (Attachment: ${attachmentTarget(c)}) can't be attached to ${target.name}.`);
    }
    const stored = node.stored?.length ?? 0;
    if (stored > containerSize(c)) out.push(`${c.name} holds ${containerSize(c)}, not ${stored}.`);
    if (node.card === "convincing_forgery") {
      const t = all.find((w) => w.node.uid === node.copies)?.node;
      if (!t) out.push("Convincing Forgery: choose an artefact in this sale for it to copy.");
      else if (t.card === "convincing_forgery") out.push("Convincing Forgery can't copy another Forgery.");
    }
  }
  return out;
}
