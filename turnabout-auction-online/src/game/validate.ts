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
      else if (!canAttachTo(c, target)) out.push(L(`${c.name} (Attachment: ${attachmentTarget(c)}) can't be attached to ${target.name}.`, `${cardLabel(c)} (Accessoire : ${attachLabel(attachmentTarget(c)!)}) ne peut pas être attaché à ${cardLabel(target)}.`));
    }
    const eff = effectiveCard(node, sale, catalog);
    const stored = node.stored?.length ?? 0;
    if (stored > containerSize(eff)) out.push(L(`${eff.name} holds ${containerSize(eff)}, not ${stored}.`, `${cardLabel(eff)} contient ${containerSize(eff)} artéfact${containerSize(eff) > 1 ? "s" : ""}, pas ${stored}.`));
    if (how === "stored" && parent && containerSize(eff) > 0) {
      const holder = effectiveCard(parent, sale, catalog);
      out.push(L(`${eff.name} is a container, so it can't be stored inside ${holder.name}.`, `${cardLabel(eff)} est un réceptacle : il ne peut pas être stocké dans ${cardLabel(holder)}.`));
    }
    if ((node.attached?.length ?? 0) > 1) out.push(L(`${eff.name} can only have 1 attachment.`, `${cardLabel(eff)} ne peut avoir qu'un seul accessoire.`));
    if (node.card === "convincing_forgery") {
      const t = all.find((w) => w.node.uid === node.copies)?.node;
      if (!t) out.push(L(`${c.name}: choose an artefact in this sale for it to copy.`, `${cardLabel(c)} : choisissez un artéfact de cette vente à copier.`));
      else if (t.card === "convincing_forgery") out.push(L(`${c.name} can't copy another Forgery.`, `${cardLabel(c)} ne peut pas copier un autre ${cardLabel(c)}.`));
    }
  }
  return out;
}

/** Cards whose choices are made before unveiling, in secret with the sale. */
export const SECRET_CHOICE = new Set(["obsidian_dagger", "torch_of_the_last_day", "yin_yang_medallion"]);

/**
 * What's wrong with the choices made before unveiling (`secret`, by card uid): the Dagger's and the Torch's artefacts
 * from the hand, the Yin-Yang Medallion's pair. Empty = valid. Every choice is optional.
 */
export function secretProblems(sale: SaleNode[], secret: Record<string, unknown>, hand: { uid: string; card: string }[], catalog: Map<string, Card>, lastTurn: boolean): string[] {
  const out: string[] = [];
  const all = walkSale(sale);
  const inSale = new Set(all.map((w) => w.node.uid));
  const taken = new Set<string>();
  for (const { node } of all) {
    const c = effectiveCard(node, sale, catalog);
    const v = secret[node.uid];
    if (v === undefined || v === null || (Array.isArray(v) && !v.length)) continue;
    if (c.id === "obsidian_dagger" || c.id === "torch_of_the_last_day") {
      const uids = Array.isArray(v) ? (v as string[]) : [v as string];
      const max = c.id === "obsidian_dagger" ? 1 : 3;
      if (c.id === "torch_of_the_last_day" && !lastTurn) out.push(L(`${c.name} only works on the last turn.`, `${cardLabel(c)} ne fonctionne qu'au dernier tour.`));
      if (uids.length > max) out.push(L(`${c.name}: choose at most ${max}.`, `${cardLabel(c)} : choisissez-en ${max} au maximum.`));
      for (const u of uids) {
        const h = hand.find((x) => x.uid === u);
        if (!h || inSale.has(u)) out.push(L(`${c.name}: choose artefacts from your hand that you aren't selling.`, `${cardLabel(c)} : choisissez des artéfacts de votre main que vous ne vendez pas.`));
        else if (taken.has(u)) out.push(L(`${catalog.get(h.card)?.name ?? u} is already set aside by another card.`, `${catalog.get(h.card) ? cardLabel(catalog.get(h.card)!) : u} est déjà mis de côté par une autre carte.`));
        taken.add(u);
      }
    }
    if (c.id === "yin_yang_medallion") {
      const pair = v as string[];
      if (!Array.isArray(pair) || pair.length !== 2 || pair[0] === pair[1] || !pair.every((u) => inSale.has(u)))
        out.push(L(`${c.name}: choose 2 different artefacts you are selling.`, `${cardLabel(c)} : choisissez 2 artéfacts différents que vous vendez.`));
    }
  }
  return [...new Set(out)];
}
