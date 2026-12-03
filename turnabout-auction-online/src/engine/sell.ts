import type { Card } from "../cards/types.js";
import { alive, destroyHeld, unitsOf, type Ctx, type Item, type Player, type Unit } from "./context.js";
import { handlers, type Handler } from "./handlers.js";
import type { Modifier, PlayerResult, SaleNode, SellInput, SellResult, UnitResult } from "./types.js";
import { cardLabel, inLang, L, lang, type Lang } from "../i18n.js";

/** Value of one unit: base, plus flat changes, never below 0, then multipliers. */
export function unitValue(base: number, mods: Modifier[], fixed = false): number {
  if (fixed) return base;
  const flats = mods.filter((m) => m.kind === "flat").reduce((s, m) => s + m.value, 0);
  const mults = mods.filter((m) => m.kind === "mult").reduce((s, m) => s * m.value, 1);
  return Math.max(0, base + flats) * mults;
}

export function breakdownLine(base: number, mods: Modifier[], fixed: boolean, value: number, baseNote = ""): string {
  if (fixed) return L(`Base ${base}, cannot be modified = ${value}`, `Base ${base}, ne peut pas être modifiée = ${value}`);
  const parts = [`Base ${base}${baseNote}`];
  for (const m of mods.filter((m) => m.kind === "flat")) parts.push(`${m.value >= 0 ? "+" : "−"}${Math.abs(m.value)} ${L("from", "par")} ${m.source}`);
  for (const m of mods.filter((m) => m.kind === "mult")) parts.push(`×${m.value} ${L("from", "par")} ${m.source}`);
  return `${parts.join(", ")} = ${value}`;
}

const handlerFor = (card: Card): Handler | undefined => {
  const h = handlers[card.id];
  return h && h.hash === card.textHash ? h : undefined;
};

/** Works out every player's sale. Explanations are written in `language` (English by default). */
export function sell(input: SellInput, cards: Card[], language: Lang = lang()): SellResult {
  return inLang(language, () => sellIn(input, cards));
}

function sellIn(input: SellInput, cards: Card[]): SellResult {
  const catalog = new Map(cards.map((c) => [c.id, c]));
  const get = (id: string) => {
    const c = catalog.get(id);
    if (!c) throw new Error(`Unknown card "${id}"`);
    return c;
  };
  const ctx: Ctx = { turn: input.turn, lastTurn: input.lastTurn ?? 5, players: [], catalog, crownOfRaActive: false };

  // ---- 1. Build every player's sale ----
  for (const pi of input.players) {
    const result: PlayerResult = { id: pi.id, units: [], saleTotal: 0, gold: [], total: 0, destroyed: [], nextTurn: [], prompts: [], manual: [] };
    const kept = (pi.kept ?? []).map((h) => ({ uid: h.uid, card: get(h.card), destroyed: false }));
    const p: Player = {
      input: pi, id: pi.id, gold: pi.gold, items: [], kept, keptAtReveal: kept.map((h) => ({ ...h })),
      destroyedCount: pi.destroyedBefore ?? 0, heartsDestroyed: 0, result,
    };
    const add = (node: SaleNode, parent: Item | undefined, how: "attached" | "stored" | "top", outer?: Item): Item => {
      const printed = get(node.card);
      const item: Item = {
        uid: node.uid, owner: p, node, printed, card: printed, attached: [], stored: [],
        outer: undefined as unknown as Item, active: true, automated: false, destroyed: false, base: 0, units: [], conds: [], setAside: [],
      };
      item.outer = outer ?? item;
      if (how === "attached") { item.attachedTo = parent; parent!.attached.push(item); }
      if (how === "stored") { item.storedIn = parent; parent!.stored.push(item); }
      p.items.push(item);
      for (const a of node.attached ?? []) add(a, item, "attached", item.outer);
      for (const s of node.stored ?? []) add(s, item, "stored", item.outer);
      return item;
    };
    for (const n of pi.sale) add(n, undefined, "top");
    ctx.players.push(p);
  }

  // ---- 2. Copies (Convincing Forgery) ----
  for (const p of ctx.players)
    for (const i of p.items) {
      if (i.printed.id !== "convincing_forgery") continue;
      const target = p.items.find((t) => t.uid === i.node.copies);
      if (!target || target.printed.id === "convincing_forgery") {
        p.result.prompts.push({ uid: i.uid, card: cardLabel(i.printed), message: L(`${cardLabel(i.printed)} must copy another artefact in the same sale (not a Forgery).`, `${cardLabel(i.printed)} doit copier un autre artéfact de la même vente (pas un autre ${cardLabel(i.printed)}).`) });
        continue;
      }
      i.card = target.printed;
    }

  // ---- 3. Which effects run ----
  for (const p of ctx.players)
    for (const i of p.items) {
      i.automated = !!handlerFor(i.card);
      i.base = i.card.baseValue ?? 0;
    }
  const setActive = (i: Item, on: boolean) => { i.active = on; };
  for (const p of ctx.players)
    for (const i of p.items) // Hollow Statue, Mask of Silence: turn off other artefacts' effects
      if (i.active) handlerFor(i.card)?.effects?.(i, ctx, setActive);
  for (const p of ctx.players)
    for (const i of p.items) {
      if (!i.automated && i.active && i.card.text) p.result.manual.push({ uid: i.uid, card: i.card.name, status: handlers[i.card.id] ? "outdated" : "manual" });
    }

  const run = (phase: keyof Handler, order?: (h: Handler) => number) => {
    const list: { i: Item; h: Handler }[] = [];
    for (const p of ctx.players)
      for (const i of p.items) {
        if (!i.active || i.destroyed) continue;
        const h = handlerFor(i.card);
        if (h && typeof h[phase] === "function") list.push({ i, h });
      }
    if (order) list.sort((a, b) => order(a.h) - order(b.h));
    for (const { i, h } of list) (h[phase] as (i: Item, c: Ctx) => void)(i, ctx);
  };

  // ---- 4. Before unveiling: artefacts from the hand set aside face down (Dagger, Torch). They leave the hand now
  //         and are destroyed after the unveiling, unless the card that set them aside was destroyed (then they go back). ----
  for (const p of ctx.players)
    for (const i of p.items) {
      const h = handlerFor(i.card);
      const max = i.active ? h?.setAside?.(i, ctx) ?? 0 : 0;
      if (!max) continue;
      const v = p.input.choices?.[i.uid];
      const uids = (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []).slice(0, max);
      for (const uid of uids) {
        const k = p.kept.findIndex((x) => x.uid === uid);
        if (k < 0) continue; // not in the hand, or already set aside by another card
        const [held] = p.kept.splice(k, 1);
        i.setAside.push(held);
      }
    }
  // Base value swaps chosen before unveiling (Yin-Yang Medallion): the Eye of Ra sees them
  run("beforeUnveil");

  /** A card destroyed before its set-aside artefacts are destroyed gives them back to the hand (Joe, 3 Dec). */
  const giveBack = () => {
    for (const p of ctx.players)
      for (const i of p.items) if (i.destroyed && i.setAside.length) { p.kept.push(...i.setAside); i.setAside = []; }
  };

  // ---- 5. On unveiling: effects that go first (Eye of Ra) for everyone, then each player's own, in the order they chose ----
  const unveiling = (first: boolean) => ctx.players.flatMap((p) => p.items.filter((i) => {
    const h = handlerFor(i.card);
    return i.active && !i.destroyed && h?.unveil && !!h.unveilFirst === first;
  }));
  for (const i of unveiling(true)) handlerFor(i.card)!.unveil!(i, ctx); // they all trigger, even one destroyed by another
  giveBack();
  for (const p of ctx.players) {
    const order = (p.input.choices?.unveilOrder as string[] | undefined) ?? [];
    const own = unveiling(false).filter((i) => i.owner === p);
    const rank = (i: Item) => { const k = order.indexOf(i.uid); return k < 0 ? order.length + own.indexOf(i) : k; };
    for (const i of [...own].sort((a, b) => rank(a) - rank(b))) if (!i.destroyed) handlerFor(i.card)!.unveil!(i, ctx);
  }
  giveBack();
  // the set-aside artefacts are destroyed during the sale; they count as destroyed this turn
  for (const p of ctx.players)
    for (const i of p.items) for (const held of i.setAside) destroyHeld(p, held, cardLabel(i.card), "setAside");

  // ---- Step 3. Base value changes first (Serpent Locket) ----
  run("base", (h) => h.baseOrder ?? 0);

  // ---- 6. Units (Royal Doubloons is 4) ----
  for (const p of ctx.players)
    for (const i of alive(p)) {
      const fixed = i.card.id === "ankh_of_osiris" && i.active && i.automated;
      const n = i.card.id === "royal_doubloons" && i.active && i.automated ? 4 : 1;
      const base = n === 4 ? Math.floor(i.base / 4) : i.base;
      i.units = Array.from({ length: n }, (_, k) => ({ uid: n > 1 ? `${i.uid}#${k + 1}` : i.uid, item: i, base, mods: [], fixed, index: k }));
    }

  // ---- 7. Conditions (every "If"), checked once the unveiling is over, before any sell value changes ----
  run("conditions");

  // ---- 8. Sell value changes, then multipliers ----
  run("flat");
  for (const p of ctx.players) {
    if (p.heartsDestroyed)
      for (let k = 0; k < p.heartsDestroyed; k++) // one gain per destroyed Heart
        for (const u of unitsOf(p)) u.mods.push({ kind: "flat", value: 40, source: cardLabel(ctx.catalog.get("heart_of_obsidian") ?? { name: "Heart of Obsidian", fr: { name: "", keyword: "", text: "" } }) });
  }
  run("react");
  run("mult");

  // Manual entries for cards the app doesn't automate
  for (const p of ctx.players)
    for (const [uid, m] of Object.entries(p.input.manual ?? {})) {
      const i = alive(p).find((x) => x.uid === uid);
      if (!i) continue;
      const byHand = L(`${cardLabel(i.card)} (entered by hand)`, `${cardLabel(i.card)} (saisi à la main)`);
      if (m.flat) for (const u of i.units) u.mods.push({ kind: "flat", value: m.flat, source: byHand });
      if (m.mult) for (const u of i.units) u.mods.push({ kind: "mult", value: m.mult, source: byHand });
      if (m.gold) p.result.gold.push({ source: byHand, amount: m.gold });
    }

  // ---- 9. Values ----
  const values = new Map<Unit, number>();
  for (const p of ctx.players)
    for (const u of unitsOf(p)) {
      const v = unitValue(u.base, u.mods, u.fixed);
      values.set(u, v);
      const cn = cardLabel(u.item.card);
      const name = u.item.units.length > 1 ? `${cn} (${u.index + 1}/${u.item.units.length})` : cn;
      const label = u.item.printed.id !== u.item.card.id ? `${name} (${cardLabel(u.item.printed)})` : name;
      const printedBase = u.item.card.baseValue ?? 0;
      const baseNote = u.item.base !== printedBase ? L(` (changed from ${printedBase})`, ` (au lieu de ${printedBase})`) : "";
      p.result.units.push({ uid: u.uid, name: label, base: u.base, mods: u.mods, fixed: u.fixed, value: v, line: breakdownLine(u.base, u.mods, u.fixed, v, baseNote) });
    }
  for (const p of ctx.players) p.result.saleTotal = p.result.units.reduce((s, u) => s + u.value, 0);

  // ---- 10. Gold from the sale (Serpent's Eye caps it) ----
  run("gold");

  // ---- 11. After the sale, once every player has been paid ----
  run("afterSale");
  for (const p of ctx.players)
    for (const h of p.kept) handlers[h.card.id]?.hash === h.card.textHash && handlers[h.card.id].kept?.(h, p, ctx);
  for (const p of ctx.players)
    if (ctx.turn < ctx.lastTurn) for (const i of alive(p)) if (i.active && i.automated) handlerFor(i.card)?.nextTurn?.(i, ctx);

  for (const p of ctx.players) p.result.total = p.result.saleTotal + p.result.gold.reduce((s, g) => s + g.amount, 0);
  return { players: ctx.players.map((p) => p.result) };
}

export type { UnitResult };
