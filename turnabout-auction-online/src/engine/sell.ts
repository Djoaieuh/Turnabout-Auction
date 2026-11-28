import type { Card } from "../cards/types.js";
import { alive, isLastTurn, unitsOf, type Ctx, type Item, type Player, type Unit } from "./context.js";
import { handlers, type Handler } from "./handlers.js";
import type { Modifier, PlayerResult, SaleNode, SellInput, SellResult, UnitResult } from "./types.js";

/** Value of one unit: base, plus flat changes, never below 0, then multipliers. */
export function unitValue(base: number, mods: Modifier[], fixed = false): number {
  if (fixed) return base;
  const flats = mods.filter((m) => m.kind === "flat").reduce((s, m) => s + m.value, 0);
  const mults = mods.filter((m) => m.kind === "mult").reduce((s, m) => s * m.value, 1);
  return Math.max(0, base + flats) * mults;
}

export function breakdownLine(base: number, mods: Modifier[], fixed: boolean, value: number, baseNote = ""): string {
  if (fixed) return `Base ${base}, cannot be modified = ${value}`;
  const parts = [`Base ${base}${baseNote}`];
  for (const m of mods.filter((m) => m.kind === "flat")) parts.push(`${m.value >= 0 ? "+" : "−"}${Math.abs(m.value)} from ${m.source}`);
  for (const m of mods.filter((m) => m.kind === "mult")) parts.push(`×${m.value} from ${m.source}`);
  return `${parts.join(", ")} = ${value}`;
}

const handlerFor = (card: Card): Handler | undefined => {
  const h = handlers[card.id];
  return h && h.hash === card.textHash ? h : undefined;
};

export function sell(input: SellInput, cards: Card[]): SellResult {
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
        outer: undefined as unknown as Item, active: true, automated: false, destroyed: false, base: 0, units: [], conds: [],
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
        p.result.prompts.push({ uid: i.uid, card: i.printed.name, message: "Convincing Forgery must copy another artefact in the same sale (not a Forgery)." });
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
    for (const i of p.items) // Smuggling Crate: stored lose effects (outer crates first, so a crate inside a crate is handled)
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

  // ---- 4. "When you sell" destroy effects, all players together (Dagger, then Torch, then Skull, then Altar) ----
  run("destroy", (h) => h.destroyOrder ?? 0);

  // ---- 5. Base value changes (Balancing Stones before Serpent Locket) ----
  run("base", (h) => h.baseOrder ?? 0);

  // ---- 6. Units (Pile of Doubloons is 4) ----
  for (const p of ctx.players)
    for (const i of alive(p)) {
      const fixed = i.card.id === "ankh" && i.active && i.automated;
      const n = i.card.id === "pile_of_doubloons" && i.active && i.automated ? 4 : 1;
      const base = n === 4 ? Math.floor(i.base / 4) : i.base;
      i.units = Array.from({ length: n }, (_, k) => ({ uid: n > 1 ? `${i.uid}#${k + 1}` : i.uid, item: i, base, mods: [], fixed, index: k }));
    }

  // ---- 7. Conditions (every "If", read before any sell value changes) ----
  run("conditions");

  // ---- 8. Sell value changes, then multipliers ----
  run("flat");
  for (const p of ctx.players) {
    if (p.heartsDestroyed)
      for (const u of unitsOf(p)) u.mods.push({ kind: "flat", value: 40 * p.heartsDestroyed, source: "Heart of Obsidian" });
  }
  run("mult");

  // Manual entries for cards the app doesn't automate
  for (const p of ctx.players)
    for (const [uid, m] of Object.entries(p.input.manual ?? {})) {
      const i = alive(p).find((x) => x.uid === uid);
      if (!i) continue;
      if (m.flat) for (const u of i.units) u.mods.push({ kind: "flat", value: m.flat, source: `${i.card.name} (entered by hand)` });
      if (m.mult) for (const u of i.units) u.mods.push({ kind: "mult", value: m.mult, source: `${i.card.name} (entered by hand)` });
      if (m.gold) p.result.gold.push({ source: `${i.card.name} (entered by hand)`, amount: m.gold });
    }

  // ---- 9. Values ----
  const values = new Map<Unit, number>();
  for (const p of ctx.players)
    for (const u of unitsOf(p)) {
      const v = unitValue(u.base, u.mods, u.fixed);
      values.set(u, v);
      const name = u.item.units.length > 1 ? `${u.item.card.name} (${u.index + 1}/${u.item.units.length})` : u.item.card.name;
      const label = u.item.printed.id !== u.item.card.id ? `${name} (Convincing Forgery)` : name;
      const printedBase = u.item.card.baseValue ?? 0;
      const baseNote = u.item.base !== printedBase ? ` (changed from ${printedBase})` : "";
      p.result.units.push({ uid: u.uid, name: label, base: u.base, mods: u.mods, fixed: u.fixed, value: v, line: breakdownLine(u.base, u.mods, u.fixed, v, baseNote) });
    }
  for (const p of ctx.players) p.result.saleTotal = p.result.units.reduce((s, u) => s + u.value, 0);

  // ---- 10. Gold effects (caps, gold to players, cards still in hand) ----
  run("gold");
  for (const p of ctx.players)
    for (const h of p.kept) handlers[h.card.id]?.hash === h.card.textHash && handlers[h.card.id].kept?.(h, p, ctx);
  for (const p of ctx.players)
    if (ctx.turn < ctx.lastTurn) for (const i of alive(p)) if (i.active && i.automated) handlerFor(i.card)?.nextTurn?.(i, ctx);

  for (const p of ctx.players) p.result.total = p.result.saleTotal + p.result.gold.reduce((s, g) => s + g.amount, 0);
  void isLastTurn;
  return { players: ctx.players.map((p) => p.result) };
}

export type { UnitResult };
