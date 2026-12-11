// The game itself, as pure functions. The server keeps one GameState per game and applies
// each player's actions through act(); every player only ever receives view(state, seat).
import type { Card } from "../cards/types.js";
import { sell } from "../engine/sell.js";
import type { SaleNode, SellResult } from "../engine/types.js";
import type { Action, CardInst, GameEvent, GameState, LogEntry, ManualTool, NextTurnDraw, Offer, OfferAsk, OfferGive, OfferView, Pending, Phase, PlayerState, PlayerView, SaleFacts } from "./types.js";
import { effectiveCard, saleProblems, walkSale } from "./validate.js";
import { both, cardLabel, eraLabel, L, lang, plural, type Bi, type Lang } from "../i18n.js";

export const HAND_SIZE = 9;
export const RESERVE_LIMIT = 4;
export const STARTING_GOLD = 200;
export const MIN_PLAYERS = 3;

/** A refused action, worded in English (message) and French (fr). */
export class RuleError extends Error {
  fr: string;
  constructor(m: Bi | string) {
    const t = typeof m === "string" ? { en: m, fr: m } : m;
    super(t.en);
    this.fr = t.fr;
  }
}
/** A sentence: plain (same in both languages, e.g. chat) or written with L("English", "Français"). */
type Msg = string | (() => string);
const bi = (m: Msg): Bi => (typeof m === "string" ? { en: m, fr: m } : both(m));
const fail = (msg: Msg): never => { throw new RuleError(bi(msg)); };

export interface Rules {
  cards: Card[];
  catalog: Map<string, Card>;
  version: string | null;
  random: () => number;
}

export function makeRules(cards: Card[], version: string | null, random: () => number = Math.random): Rules {
  return { cards, catalog: new Map(cards.map((c) => [c.id, c])), version, random };
}

export function allEras(r: Rules) {
  const by = new Map<string, Set<string>>();
  for (const c of r.cards) if (c.era !== "N/A") by.set(c.era, (by.get(c.era) ?? new Set()).add(c.set));
  return [...by].map(([era, sets]) => ({ era, sets: [...sets].sort() })).sort((a, b) => a.era.localeCompare(b.era));
}

// ---------------- creating and joining ----------------

const newPlayer = (seat: string, name: string): PlayerState => ({
  seat, name, gold: STARTING_GOLD, reserve: [], display: [], drawn: [], pendingReserve: null, placed: false, doneTrading: false,
  sale: [], facts: { firstTrade: false, tradedWith: [], trades: 0 }, locked: false, secret: {}, choices: {}, manual: {}, confirmed: false,
  actions: {}, actionOrder: [], torchDrawn: {}, lastReceived: null,
  history: {}, mapPartsSold: 0, destroyedThisTurn: 0, owesDestroy: 0, pending: [], stats: { trades: 0, bestSale: 0, bestSaleTurn: 0 },
});
const noNextDraw = (): NextTurnDraw => ({ extra: {}, none: {}, exactly: null, destroyAfterDraw: {} });

/** Card ids renamed in 0.2 (the id comes from the English name). */
const RENAMED_0_2: Record<string, string> = {
  wine_jug: "dionysuss_wine_cup",
  golden_contract: "tablet_of_the_oracle",
  gold_scale: "scales_of_themis",
  olympic_flame: "torch_of_olympia",
  racing_chariot: "champions_chariot",
  lyre: "lyre_of_apollo",
  flute: "pans_flute",
  drum: "satyrs_drum",
  jade_necklace: "necklace_of_quetzalcoatl",
  hungry_idol: "devouring_idol",
  offering_bowl: "sacrificial_bowl",
  ceremonial_torch: "torch_of_the_last_day",
  sealed_urn: "emperors_sealed_urn",
  altar_of_ra: "eye_of_ra",
  ankh: "ankh_of_osiris",
  temple_statue: "golden_buddha",
  blessing_charm: "sacred_prayer_beads",
  balancing_stones: "yin_yang_medallion",
  grappling_hook: "spymasters_mirror",
  smoke_bomb: "shadow_double",
  katana_stand: "emperors_katana_stand",
  daruma_doll: "golden_daruma",
  treasure_map_part: "captain_kidds_map_piece",
  loot_sack: "bottomless_rum_barrel",
  pile_of_doubloons: "royal_doubloons",
  smugglers_account: "forged_royal_seal",
  smugglers_commission: "smugglers_secret_map",
  smuggling_crate: "hollow_statue",
  customs_stamp: "royal_seal",
  trade_charter: "merchants_globe",
  traded_cargo: "exotic_vase",
  trading_crate: "golden_chest",
  trading_manifest: "company_ledger",
};
/** Card ids renamed in 0.4 (same card, new name). */
const RENAMED_0_4: Record<string, string> = {
  company_ledger: "captains_ledger",
  rearguard_banner: "warlords_golden_helmet",
  emperors_katana_stand: "imperial_war_wagon",
  commanders_war_fan: "samurai_clan_banner",
};
const renamed = (id: string) => RENAMED_0_4[RENAMED_0_2[id] ?? id] ?? RENAMED_0_2[id];
/** Renames old card ids anywhere in a saved game (cards, sales, pending questions). */
function renameCards(x: unknown): void {
  if (Array.isArray(x)) { x.forEach(renameCards); return; }
  if (!x || typeof x !== "object") return;
  const o = x as Record<string, unknown>;
  if (typeof o.card === "string" && renamed(o.card)) o.card = renamed(o.card);
  if (typeof o.source === "string" && renamed(o.source)) o.source = renamed(o.source);
  for (const v of Object.values(o)) renameCards(v);
}

/** Fills in fields added after a game was saved, so old saves keep working. With the rules, cards that have left the
 * game since (Rising Sun Amulet in 0.2; Map Piece, Royal Seal, Golden Daruma… in 0.4) are taken out of unfinished games. */
export function upgrade(g: GameState, r?: Rules): GameState {
  if (g.phase !== "finished") {
    for (const k of ["deck", "discard", "players", "offers", "trades"] as const) renameCards(g[k]);
    const gone = (c: CardInst) => c.card !== "rising_sun_amulet" && (!r || r.catalog.has(c.card));
    g.deck = g.deck.filter(gone);
    g.discard = g.discard.filter(gone);
    const keepNode = (n: SaleNode): boolean => gone(n);
    const cleanSale = (ns: SaleNode[]): SaleNode[] => ns.filter(keepNode).map((n) => ({ ...n, attached: n.attached && cleanSale(n.attached), stored: n.stored && cleanSale(n.stored) }));
    for (const p of Object.values(g.players)) {
      p.reserve = p.reserve.filter(gone); p.display = p.display.filter(gone); p.drawn = p.drawn.filter(gone);
      p.sale = cleanSale(p.sale ?? []);
      p.pending = (p.pending ?? []).filter((x) => !("cards" in x) || (x.cards = x.cards.filter(gone)).length > 0);
    }
  }
  g.offers ??= [];
  g.trades ??= [];
  g.nextDraw ??= noNextDraw();
  g.firstTrade ??= null;
  g.offerBlocks ??= {};
  g.events ??= [];
  // Offers from before face-down cards could no longer be asked for.
  for (const o of g.offers) {
    if (o.status === "open" && (o.ask as { reserveCount?: number }).reserveCount) { o.status = "void"; setReason(o, () => L("Reserve cards can no longer be asked for.", "On ne peut plus demander de cartes de la réserve.")); }
    delete (o.ask as { reserveCount?: number }).reserveCount;
  }
  g.lostTreasures ??= 0;
  g.actionLevel ??= null;
  for (const p of Object.values(g.players)) {
    p.pending ??= [];
    p.stats ??= { trades: 0, bestSale: 0, bestSaleTurn: 0 };
    p.secret ??= {};
    p.owesDestroy ??= 0;
    p.actions ??= {};
    p.actionOrder ??= [];
    p.torchDrawn ??= {};
    p.lastReceived ??= null;
  }
  return g;
}

export function createGame(r: Rules, id: string, hostName: string, token: string): GameState {
  const g: GameState = {
    id, version: r.version, createdAt: new Date().toISOString(), phase: "lobby", turn: 0, lastTurn: 5, host: "p1",
    seats: [], eras: [], deck: [], discard: [], players: {}, turns: [], winners: [], log: [], nextUid: 1,
    offers: [], trades: [], nextDraw: noNextDraw(), firstTrade: null, offerBlocks: {}, events: [], lostTreasures: 0, actionLevel: null,
  };
  join(g, hostName, token);
  return g;
}

/** Joins the game, or returns the existing seat for this name (reconnecting). */
export function join(g: GameState, name: string, token: string): { seat: string; token: string; rejoined: boolean } {
  const clean = name.trim().slice(0, 24);
  if (!clean) fail(() => L("Enter a name.", "Entrez un nom."));
  const existing = g.seats.find((s) => s.name.toLowerCase() === clean.toLowerCase());
  if (existing) return { seat: existing.seat, token: existing.token, rejoined: true };
  if (g.phase !== "lobby") fail(() => L("This game has already started. Use the name you joined with to get your seat back.", "Cette partie a déjà commencé. Utilisez le nom avec lequel vous l'avez rejointe pour retrouver votre place."));
  if (players(g).length >= 8) fail(() => L("This game is full.", "Cette partie est complète."));
  const seat = `p${g.seats.length + 1}`;
  g.seats.push({ seat, name: clean, token });
  g.players[seat] = newPlayer(seat, clean);
  log(g, "game", () => L(`${clean} joined.`, `${clean} a rejoint la partie.`));
  return { seat, token, rejoined: false };
}

export function seatForToken(g: GameState, token: string): string | null {
  return g.seats.find((s) => s.token === token)?.seat ?? null;
}

// ---------------- helpers ----------------

function log(g: GameState, kind: LogEntry["kind"], text: Msg, seat?: string) {
  const t = bi(text);
  g.log.push({ n: g.log.length + 1, turn: g.turn, phase: g.phase, seat, kind, text: t.en, fr: t.fr, at: new Date().toISOString() });
}
/** Records a structured event for analysis. */
function ev(g: GameState, type: GameEvent["type"], seat: string | undefined, data: Record<string, unknown>) {
  g.events.push({ n: g.events.length + 1, at: new Date().toISOString(), turn: g.turn, phase: g.phase, type, ...(seat ? { seat } : {}), data });
}
const cardIds = (cs: CardInst[]) => cs.map((c) => c.card);
/** A sale as card ids: [{ card, attached: [...], stored: [...] }] */
const saleShape = (nodes: SaleNode[]): unknown[] => nodes.map((n) => ({
  card: n.card, ...(n.copies ? { copies: n.copies } : {}),
  ...(n.attached?.length ? { attached: saleShape(n.attached) } : {}), ...(n.stored?.length ? { stored: saleShape(n.stored) } : {}),
}));

/** Sets an offer's reason in both languages. */
const setReason = (o: Offer, m: Msg) => { const t = bi(m); o.reason = t.en; o.reasonFr = t.fr; };
const order = (g: GameState) => g.seats.map((s) => s.seat);
/** The people playing (spectators are seated but don't play). */
const players = (g: GameState) => g.seats.filter((s) => !s.spectator).map((s) => g.players[s.seat]);
const isSpectator = (g: GameState, seat: string) => !!g.seats.find((s) => s.seat === seat)?.spectator;
const nameOf = (g: GameState, seat: string) => g.players[seat]?.name ?? seat;
const cardName = (r: Rules, c: CardInst) => { const k = r.catalog.get(c.card); return k ? cardLabel(k) : c.card; };
/** A card named by id (or, in old saves, by its English name), in the current language. */
const idName = (r: Rules, id: string) => { const k = r.catalog.get(id) ?? r.cards.find((c) => c.name === id); return k ? cardLabel(k) : id; };
const andList = (xs: string[]) => xs.join(L(" and ", " et "));
const names = (r: Rules, cs: CardInst[]) => cs.map((c) => cardName(r, c)).join(", ");
const hand = (p: PlayerState) => [...p.reserve, ...p.display];
/** The engine names players by seat ("p2"); show names instead. */
const named = (g: GameState, text: string) => text.replace(/\bp\d+\b/g, (seat) => g.players[seat]?.name ?? seat);
function nameResults(g: GameState, res: SellResult): SellResult {
  for (const p of res.players) {
    for (const x of p.gold) x.source = named(g, x.source);
    for (const n of p.nextTurn) n.effect = named(g, n.effect);
    for (const m of p.prompts) m.message = named(g, m.message);
  }
  return res;
}

function shuffle<T>(r: Rules, list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function takeFromHand(p: PlayerState, uid: string): CardInst {
  for (const zone of [p.reserve, p.display]) {
    const i = zone.findIndex((c) => c.uid === uid);
    if (i >= 0) return zone.splice(i, 1)[0];
  }
  return fail(() => L("That artefact isn't in your hand.", "Cet artéfact n'est pas dans votre main."));
}

function drawOne(g: GameState): CardInst | null {
  return g.deck.shift() ?? null;
}

/** The last turn for this player's effects (Eclipse Stone in their sale makes any turn count). */
function isLastTurnFor(g: GameState, p: PlayerState, r: Rules) {
  return g.turn >= g.lastTurn || walkSale(p.sale).some((w) => effectiveCard(w.node, p.sale, r.catalog).id === "eclipse_stone");
}

// ---------------- phases ----------------

function nd0Text(g: GameState) {
  const nd = g.nextDraw;
  if (nd.exactly !== null) return L(`Everyone draws exactly ${nd.exactly}.`, `Tout le monde pioche exactement ${nd.exactly}.`); // only in games saved before 0.2
  const parts = [
    ...Object.entries(nd.none).filter(([, v]) => v).map(([s]) => L(`${nameOf(g, s)} can't draw`, `${nameOf(g, s)} ne pioche pas`)),
    ...Object.entries(nd.extra).filter(([, v]) => v > 0).map(([s, v]) => L(`${nameOf(g, s)} draws ${v} extra`, `${nameOf(g, s)} pioche ${v} de plus`)),
    ...Object.entries(nd.destroyAfterDraw).filter(([, v]) => v > 0).map(([s, v]) => L(`${nameOf(g, s)} must destroy ${v} at the end of the draw phase`, `${nameOf(g, s)} doit en détruire ${v} à la fin de la phase de pioche`)),
  ];
  return parts.length ? L(`From last turn: ${parts.join(", ")}.`, `Effets du tour précédent : ${parts.join(", ")}.`) : "";
}

function startTurn(r: Rules, g: GameState) {
  g.phase = "draw";
  for (const p of players(g)) {
    Object.assign(p, {
      drawn: [], pendingReserve: null, placed: false, doneTrading: false, sale: [], locked: false, secret: {}, choices: {}, manual: {}, confirmed: false,
      actions: {}, actionOrder: [], torchDrawn: {}, lastReceived: null,
      facts: { firstTrade: false, tradedWith: [], trades: 0 }, destroyedThisTurn: 0, owesDestroy: 0,
    });
    const nd = g.nextDraw;
    const need = nd.exactly !== null ? nd.exactly : nd.none[p.seat] ? 0 : Math.max(0, HAND_SIZE - hand(p).length) + (nd.extra[p.seat] ?? 0);
    for (let k = 0; k < need; k++) {
      const c = drawOne(g);
      if (!c) break;
      p.drawn.push(c);
      p.history[c.uid] = { obtainedTurn: g.turn, byTrade: false, drawnTurn: g.turn };
    }
    p.pending = p.pending.filter((x) => x.kind === "place");
    p.owesDestroy = nd.destroyAfterDraw[p.seat] ?? 0; // at the end of the draw phase, even if they couldn't draw
    if (!p.drawn.length && !p.pending.length) { p.placed = true; p.pendingReserve = []; }
  }
  const nd = g.nextDraw;
  ev(g, "turn_start", undefined, {
    deckLeft: g.deck.length,
    players: Object.fromEntries(players(g).map((p) => [p.seat, {
      gold: p.gold, drew: cardIds(p.drawn), reserve: cardIds(p.reserve), display: cardIds(p.display),
      ...(nd.extra[p.seat] ? { extraDraw: nd.extra[p.seat] } : {}), ...(nd.none[p.seat] ? { noDraw: true } : {}),
      ...(nd.destroyAfterDraw[p.seat] ? { mustDestroy: nd.destroyAfterDraw[p.seat] } : {}),
    }])),
    ...(nd.exactly !== null ? { everyoneDrawsExactly: nd.exactly } : {}),
  });
  // worded now, before the next-turn effects are cleared
  const begins = both(() => {
    const note = nd0Text(g);
    return L(`Turn ${g.turn} begins. ${players(g).map((p) => `${p.name} draws ${p.drawn.length}`).join(", ")}.`, `Le tour ${g.turn} commence. ${players(g).map((p) => `${p.name} pioche ${p.drawn.length}`).join(", ")}.`) + (note ? ` ${note}` : "");
  });
  g.nextDraw = noNextDraw();
  g.drawEnding = false;
  g.firstTrade = null;
  g.offerBlocks = {};
  log(g, "game", () => L(begins.en, begins.fr));
  if (g.deck.length === 0) log(g, "game", () => L("The deck is empty.", "La pioche est vide."));
  advance(r, g);
}

/** Moves to the next phase when everyone is ready. */
function advance(r: Rules, g: GameState) {
  const ps = players(g);
  if (g.phase === "draw" && ps.every((p) => p.placed) && !g.drawEnding) {
    // Everyone has chosen: all placements are revealed at the same time
    for (const p of ps) {
      const ids = new Set(p.pendingReserve ?? []);
      const toReserve = p.drawn.filter((c) => ids.has(c.uid));
      const toDisplay = p.drawn.filter((c) => !ids.has(c.uid));
      ev(g, "placed", p.seat, { reserve: cardIds(toReserve), display: cardIds(toDisplay) });
      p.reserve.push(...toReserve);
      for (const c of toDisplay) putOnDisplay(r, g, p, c);
      p.drawn = [];
      p.pendingReserve = null;
      if (toReserve.length + toDisplay.length)
        log(g, "game", () => L(`${p.name} put ${toReserve.length} in reserve and ${toDisplay.length} on display`, `${p.name} a mis ${toReserve.length} en réserve et ${toDisplay.length} en vitrine`) + `${toDisplay.length ? ` (${names(r, toDisplay)})` : ""}.`, p.seat);
    }
    // End of the draw phase: Necklace of Quetzalcoatl
    g.drawEnding = true;
    for (const p of ps) {
      const n = Math.min(p.owesDestroy, hand(p).length);
      p.owesDestroy = 0;
      if (n > 0) {
        p.pending.push({ id: `q${g.nextUid++}`, kind: "destroy", source: "necklace_of_quetzalcoatl", count: n });
        log(g, "game", () => L(`${p.name} must destroy ${n} artefact${n > 1 ? "s" : ""} from their hand (${idName(r, "necklace_of_quetzalcoatl")}).`, `${p.name} doit détruire ${n} artéfact${n > 1 ? "s" : ""} de sa main (${idName(r, "necklace_of_quetzalcoatl")}).`), p.seat);
      }
    }
  }
  if (g.phase === "draw" && g.drawEnding && ps.every((p) => !p.pending.some((x) => x.kind === "destroy"))) {
    g.drawEnding = false;
    g.phase = "trade";
    log(g, "game", () => L("Trading phase.", "Phase d'échange."));
  }
  if (g.phase === "trade" && ps.every((p) => p.doneTrading && !p.pending.length)) {
    for (const o of g.offers) if (o.status === "open") {
      o.status = "cancelled"; setReason(o, () => L("Trading ended.", "La phase d'échange est terminée."));
      ev(g, "offer_closed", o.from, { offer: o.id, status: "cancelled", reason: "trading ended" });
    }
    g.phase = "sell";
    log(g, "game", () => L("Selling phase.", "Phase de vente."));
  }
  if (g.phase === "sell" && ps.every((p) => p.locked)) {
    g.phase = "actions";
    g.actionLevel = null;
    for (const p of ps) p.confirmed = false;
    log(g, "game", () => L("Sales revealed. ", "Ventes révélées. ") + ps.map((p) => `${p.name}${L(":", " :")} ${walkSale(p.sale).length ? names(r, walkSale(p.sale).map((w) => ({ uid: w.node.uid, card: w.node.card }))) : L("nothing", "rien")}`).join(" · "));
  }
  if (g.phase === "actions") stepActions(r, g);
  if (g.phase === "results" && ps.every((p) => p.confirmed)) finishSale(r, g);
}

/** The engine's input for the current sales. */
export function sellInput(g: GameState) {
  return {
    turn: g.turn,
    lastTurn: g.lastTurn,
    players: players(g).map((p) => {
      const sold = new Set(walkSale(p.sale).map((w) => w.node.uid));
      const state: Record<string, { obtainedThisTurn?: boolean; obtainedByTrade?: boolean; revealedThisTurn?: boolean; drawnThisTurn?: boolean }> = {};
      for (const uid of sold) {
        const h = p.history[uid];
        if (h) state[uid] = { obtainedThisTurn: h.obtainedTurn === g.turn, obtainedByTrade: h.byTrade, revealedThisTurn: h.revealedTurn === g.turn, drawnThisTurn: h.drawnTurn === g.turn };
      }
      return {
        id: p.seat, gold: p.gold, sale: p.sale, kept: hand(p).filter((c) => !sold.has(c.uid)),
        firstTrade: p.facts.firstTrade, tradedWith: p.facts.tradedWith, trades: p.facts.trades,
        destroyedBefore: p.destroyedThisTurn, state, choices: { ...p.choices, ...p.actions, actionOrder: p.actionOrder }, manual: p.manual,
      };
    }),
    lostTreasures: g.lostTreasures,
  };
}

/** Every player's sale result, with explanations in `language`. */
export function computeResults(r: Rules, g: GameState, language: Lang = "en"): SellResult {
  return nameResults(g, sell(sellInput(g), r.cards, language));
}

function finishSale(r: Rules, g: GameState) {
  const res = computeResults(r, g);
  const resFr = computeResults(r, g, "fr");
  const record: GameState["turns"][number] = { turn: g.turn, sales: {}, goldAfter: {} };
  for (const pr of res.players) {
    const p = g.players[pr.id];
    const goldBefore = p.gold;
    const prFr = resFr.players.find((x) => x.id === pr.id)!;
    const inMine = () => (lang() === "fr" ? prFr : pr);
    const sold = walkSale(p.sale);
    const soldUids = new Set(sold.map((w) => w.node.uid));
    // Sold artefacts (destroyed ones too) and artefacts destroyed from the hand go to the discard pile
    for (const zone of [p.reserve, p.display]) {
      for (const c of [...zone]) {
        const destroyedFromHand = pr.destroyed.some((d) => d.from !== "sale" && d.uid === c.uid);
        if (soldUids.has(c.uid) || destroyedFromHand) {
          zone.splice(zone.indexOf(c), 1);
          g.discard.push(c);
          delete p.history[c.uid];
        }
      }
    }
    p.gold += pr.total;
    for (const n of pr.nextTurn) for (const d of n.draw ?? []) {
      if (!g.players[d.player]) continue;
      if (d.extra) g.nextDraw.extra[d.player] = (g.nextDraw.extra[d.player] ?? 0) + d.extra;
      if (d.none) g.nextDraw.none[d.player] = true;
      if (d.exactly) g.nextDraw.exactly = d.exactly;
      if (d.destroy) g.nextDraw.destroyAfterDraw[d.player] = (g.nextDraw.destroyAfterDraw[d.player] ?? 0) + d.destroy;
    }
    if (pr.saleTotal > p.stats.bestSale) { p.stats.bestSale = pr.saleTotal; p.stats.bestSaleTurn = g.turn; }
    const nodeOf = new Map(sold.map((w) => [w.node.uid, w.node]));
    ev(g, "sale", p.seat, {
      sale: saleShape(p.sale),
      units: pr.units.map((u) => {
        const node = nodeOf.get(u.uid.split("#")[0]);
        const card = node ? effectiveCard(node, p.sale, r.catalog).id : null;
        return { card, ...(node && card !== node.card ? { printed: node.card } : {}), name: u.name, base: u.base, mods: u.mods, fixed: u.fixed, value: u.value };
      }),
      saleTotal: pr.saleTotal, ...(pr.cappedFrom ? { cappedFrom: pr.cappedFrom } : {}),
      gold: pr.gold, total: pr.total, goldBefore, goldAfter: p.gold,
      destroyed: pr.destroyed.map((d) => ({ name: d.name, from: d.from, by: d.by })),
      nextTurn: pr.nextTurn.map((n) => ({ source: n.source, effect: n.effect })),
      kept: cardIds(hand(p)), actions: p.actions, actionOrder: p.actionOrder, choices: p.choices, manual: p.manual,
    });
    record.sales[p.seat] = {
      cards: sold.map((w) => r.catalog.get(w.node.card)!.name), lines: pr.units.map((u) => `${u.name}: ${u.line}`),
      linesFr: prFr.units.map((u) => `${u.name} : ${u.line}`), saleTotal: pr.saleTotal, total: pr.total,
    };
    log(g, "game", () => {
      const x = inMine();
      const extras = x.gold.map((y) => `${y.source} ${y.amount >= 0 ? "+" : ""}${y.amount}`);
      return L(`${p.name} earns ${x.total} (sale ${x.saleTotal}${x.cappedFrom ? `, capped from ${x.cappedFrom}` : ""}${extras.length ? `; ${extras.join(", ")}` : ""}).`,
        `${p.name} gagne ${x.total} (vente ${x.saleTotal}${x.cappedFrom ? `, plafonnée au lieu de ${x.cappedFrom}` : ""}${extras.length ? ` ; ${extras.join(", ")}` : ""}).`);
    }, p.seat);
    pr.destroyed.forEach((d, k) => { if (d.from !== "sale") log(g, "game", () => { const y = inMine().destroyed[k]; return L(`${p.name}'s ${y.name} was destroyed by ${y.by}.`, `${y.name} de ${p.name} a été détruit par ${y.by}.`); }, p.seat); });
    pr.nextTurn.forEach((_, k) => log(g, "game", () => { const y = inMine().nextTurn[k]; return L(`Next turn: ${y.effect} (${y.source})`, `Au prochain tour : ${y.effect} (${y.source})`); }, p.seat));
  }
  for (const p of players(g)) record.goldAfter[p.seat] = p.gold;
  g.turns.push(record);

  if (g.turn >= g.lastTurn) {
    g.phase = "finished";
    const best = Math.max(...players(g).map((p) => p.gold));
    g.winners = players(g).filter((p) => p.gold === best).map((p) => p.seat);
    const who = g.winners.map((s) => nameOf(g, s));
    const ranked = [...players(g)].sort((a, b) => b.gold - a.gold);
    ev(g, "game_end", undefined, {
      winners: g.winners,
      standings: ranked.map((p) => ({ seat: p.seat, name: p.name, gold: p.gold, rank: ranked.findIndex((q) => q.gold === p.gold) + 1, trades: p.stats.trades, bestSale: p.stats.bestSale, display: cardIds(p.display), reserve: cardIds(p.reserve) })),
    });
    log(g, "game", () => L(`Game over. ${andList(who)} win${who.length > 1 ? " (a shared win)" : "s"} with ${best} gold.`,
      `Fin de la partie. ${andList(who)} ${who.length > 1 ? "gagnent (victoire partagée)" : "gagne"} avec ${best} or.`));
    return;
  }
  g.turn++;
  startTurn(r, g);
}

// ---------------- Sell phase, Step 2: priority actions ----------------

const ACTION_CARD: Record<string, string> = { eye: "eye_of_ra", torch: "torch_of_the_last_day", bowl: "sacrificial_bowl", beads: "sacred_prayer_beads", yinyang: "yin_yang_medallion", pearls: "cleopatras_pearls" };

/** Step 2: resolves the Priority +X actions one priority at a time, highest first. Moves to Step 3 (results) once none is left. */
function stepActions(r: Rules, g: GameState) {
  const res = computeResults(r, g);
  const open = res.players.flatMap((pr) => pr.actions.filter((x) => !x.done).map((x) => ({ seat: pr.id, x })));
  if (!open.length) {
    g.actionLevel = null;
    g.phase = "results";
    for (const p of players(g)) p.confirmed = false;
    return;
  }
  const level = Math.max(...open.map((o) => o.x.priority));
  if (g.actionLevel === level) return;
  g.actionLevel = level;
  // Torch of the Last Day draws its 3 when its priority comes up, before anyone chooses
  for (const { seat, x } of open) if (x.priority === level && x.kind === "torch") torchDraw(r, g, g.players[seat], x.uid);
  const who = [...new Set(open.filter((o) => o.x.priority === level).map((o) => o.seat))].map((s) => nameOf(g, s));
  log(g, "game", () => L(`Priority +${level}: ${andList(who)} ${who.length > 1 ? "act" : "acts"}.`, `Priorité +${level} : ${andList(who)} ${who.length > 1 ? "agissent" : "agit"}.`));
}

/** The 3 artefacts a Torch of the Last Day draws go into the hand (reserve first, while there's room). */
function torchDraw(r: Rules, g: GameState, p: PlayerState, torch: string) {
  if (p.torchDrawn[torch]) return;
  const cards: CardInst[] = [];
  for (let k = 0; k < 3; k++) { const d = drawOne(g); if (!d) break; cards.push(d); }
  p.torchDrawn[torch] = cards.map((c) => c.uid);
  for (const c of cards) {
    p.history[c.uid] = { obtainedTurn: g.turn, byTrade: false, drawnTurn: g.turn };
    putOnDisplay(r, g, p, c); // face up, on the display (Joe, 11 Dec)
  }
  ev(g, "ability", p.seat, { card: "torch_of_the_last_day", drew: cardIds(cards) });
  log(g, "game", () => L(`${p.name}'s ${idName(r, "torch_of_the_last_day")} drew ${cards.length} artefact${cards.length === 1 ? "" : "s"}.`, `La ${idName(r, "torch_of_the_last_day")} de ${p.name} a pioché ${cards.length} artéfact${cards.length > 1 ? "s" : ""}.`), p.seat);
}

/** One answer to one Step 2 action. Checked against what's on the table now. */
function actStep(r: Rules, g: GameState, p: PlayerState, key: string, answer: unknown) {
  const mine = computeResults(r, g).players.find((x) => x.id === p.seat)!;
  const task = mine.actions.find((x) => x.key === key && !x.done) ?? fail(() => L("There's nothing to answer there.", "Il n'y a rien à répondre ici."));
  if (task.priority !== g.actionLevel) fail(() => L(`Wait for the Priority +${g.actionLevel} actions first.`, `Attendez d'abord les actions de Priorité +${g.actionLevel}.`));
  const card = idName(r, task.card);
  const sold = new Set(walkSale(p.sale).map((w) => w.node.uid));
  // sold and not destroyed by a higher priority (an Eye of Ra, +3); this priority's own picks aren't made yet
  const alive = new Set(task.priority >= 3 ? sold : mine.units.map((u) => u.uid.split("#")[0]));
  const uidsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((u): u is string => typeof u === "string") : typeof v === "string" && v ? [v] : []);
  // hand artefacts another action of yours already took this priority (a Bowl's picks are destroyed at the sale)
  const taken = new Set(Object.entries(p.actions).filter(([k]) => k !== key && mine.actions.some((x) => x.key === k && x.kind === "bowl")).flatMap(([, v]) => uidsOf(v)));
  const inHand = (u: string) => hand(p).some((c) => c.uid === u) && !sold.has(u) && !taken.has(u);
  const cardOf = (u: string) => [...hand(p), ...walkSale(p.sale).map((w) => ({ uid: w.node.uid, card: w.node.card }))].find((c) => c.uid === u)!;
  let note: () => string;
  switch (task.kind) {
    case "eye": {
      const u = uidsOf(answer)[0];
      const otherEyes = Object.entries(p.actions).filter(([k]) => k.startsWith("eye:") && k !== key).map(([, v]) => v);
      if (![...alive].some((x) => !otherEyes.includes(x))) { // another Eye of Ra already took their last artefact
        p.actions[key] = false;
        note = () => L(`${p.name} had nothing left on sale for the ${card}.`, `${p.name} n'avait plus rien en vente pour l'${card}.`);
        break;
      }
      if (!u || !alive.has(u) || otherEyes.includes(u)) fail(() => L("Choose one of your artefacts on sale.", "Choisissez un de vos artéfacts en vente."));
      p.actions[key] = u;
      note = () => L(`${p.name} destroyed ${cardName(r, cardOf(u))} (${card}).`, `${p.name} a détruit ${cardName(r, cardOf(u))} (${card}).`);
      break;
    }
    case "torch": {
      const drew = p.torchDrawn[task.uid] ?? [];
      const us = [...new Set(uidsOf(answer))];
      if (us.some((u) => !drew.includes(u) || !inHand(u))) fail(() => L(`Choose among the artefacts the ${card} drew.`, `Choisissez parmi les artéfacts piochés par la ${card}.`));
      p.actions[key] = { drew, destroy: us };
      note = () => (us.length ? L(`${p.name} destroyed ${names(r, us.map(cardOf))} (${card}).`, `${p.name} a détruit ${names(r, us.map(cardOf))} (${card}).`) : L(`${p.name} kept what the ${card} drew.`, `${p.name} a gardé ce que la ${card} a pioché.`));
      break;
    }
    case "bowl": {
      const us = [...new Set(uidsOf(answer))];
      if (us.length > 2 || us.some((u) => !inHand(u))) fail(() => L("Choose up to 2 artefacts from your hand.", "Choisissez jusqu'à 2 artéfacts de votre main."));
      p.actions[key] = us;
      note = () => (us.length ? L(`${p.name} destroyed ${names(r, us.map(cardOf))} (${card}).`, `${p.name} a détruit ${names(r, us.map(cardOf))} (${card}).`) : L(`${p.name} didn't use the ${card}.`, `${p.name} n'a pas utilisé la ${card}.`));
      break;
    }
    case "beads": {
      const u = uidsOf(answer)[0];
      if (!u || !inHand(u)) fail(() => L("Choose an artefact from your hand.", "Choisissez un artéfact de votre main."));
      const c = takeFromHand(p, u);
      delete p.history[c.uid];
      g.deck = shuffle(r, [...g.deck, c]);
      p.actions[key] = { uid: c.uid, card: c.card };
      note = () => L(`${p.name} shuffled ${cardName(r, c)} back into the deck (${card}).`, `${p.name} a remis ${cardName(r, c)} dans la pioche (${card}).`);
      break;
    }
    case "yinyang": {
      const us = uidsOf(answer);
      if (us.length && (us.length !== 2 || us[0] === us[1] || !us.every((u) => alive.has(u)))) fail(() => L("Choose 2 different artefacts you are selling, or none.", "Choisissez 2 artéfacts différents que vous vendez, ou aucun."));
      p.actions[key] = us.length ? us : false;
      note = () => (us.length ? L(`${p.name} swapped the base values of ${names(r, us.map(cardOf))} (${card}).`, `${p.name} a échangé les valeurs de base de ${names(r, us.map(cardOf))} (${card}).`) : L(`${p.name} didn't use the ${card}.`, `${p.name} n'a pas utilisé le ${card}.`));
      break;
    }
    case "pearls": {
      const u = uidsOf(answer)[0];
      if (!u || !alive.has(u)) fail(() => L("Choose one of your artefacts on sale.", "Choisissez un de vos artéfacts en vente."));
      p.actions[key] = u;
      note = () => L(`${p.name} chose ${cardName(r, cardOf(u))} for the ${card}.`, `${p.name} a choisi ${cardName(r, cardOf(u))} pour les ${card}.`);
      break;
    }
  }
  p.actionOrder.push(key);
  ev(g, "answered", p.seat, { kind: task.kind, source: ACTION_CARD[task.kind], key, answer: p.actions[key] });
  log(g, "game", note!, p.seat);
}

/** The default answer to a Step 2 action, when the host makes everyone ready. */
export function defaultAction(r: Rules, g: GameState, p: PlayerState, kind: string, key: string): unknown {
  const base = (c: CardInst) => r.catalog.get(c.card)?.baseValue ?? 0;
  const sold = new Set(walkSale(p.sale).map((w) => w.node.uid));
  const held = hand(p).filter((c) => !sold.has(c.uid));
  if (kind === "eye") {
    const used = Object.entries(p.actions).filter(([k]) => k.startsWith("eye:") && k !== key).map(([, v]) => v);
    return walkSale(p.sale).map((w) => w.node).filter((n) => !used.includes(n.uid)).sort((a, b) => (r.catalog.get(a.card)?.baseValue ?? 0) - (r.catalog.get(b.card)?.baseValue ?? 0))[0]?.uid;
  }
  if (kind === "beads") return [...held].sort((a, b) => base(a) - base(b))[0]?.uid; // mandatory: the lowest base value
  if (kind === "pearls") { // the first one still on sale (an Eye of Ra may have destroyed some)
    const alive = new Set(computeResults(r, g).players.find((x) => x.id === p.seat)?.units.map((u) => u.uid.split("#")[0]) ?? []);
    return walkSale(p.sale).find((w) => alive.has(w.node.uid))?.node.uid;
  }
  return kind === "yinyang" ? null : [];
}

// ---------------- actions ----------------

export function act(r: Rules, g: GameState, seat: string, a: Action): void {
  actOnce(r, g, seat, a);
  tidyPending(r, g);
}

/** A Spymaster's Mirror can't wait on someone with nothing left in reserve (they traded or revealed it all): drop it. */
function tidyPending(r: Rules, g: GameState) {
  let dropped = false;
  for (const q of players(g)) {
    if (q.reserve.length || !q.pending.some((x) => x.kind === "revealOne")) continue;
    q.pending = q.pending.filter((x) => x.kind !== "revealOne");
    dropped = true;
    log(g, "game", () => L(`${q.name} has nothing left in reserve to reveal.`, `${q.name} n'a plus rien en réserve à révéler.`), q.seat);
  }
  if (dropped) { checkOffers(r, g); advance(r, g); }
}

function actOnce(r: Rules, g: GameState, seat: string, a: Action): void {
  const p = g.players[seat] ?? fail(() => L("You're not in this game.", "Vous ne faites pas partie de cette partie."));
  const need = (...phases: Phase[]) => { if (!phases.includes(g.phase)) fail(() => L(`You can't do that now (${g.phase} phase).`, `Vous ne pouvez pas faire cela maintenant (phase : ${({ lobby: "salon", draw: "pioche", trade: "échange", sell: "vente", results: "résultats", finished: "partie terminée" } as Record<string, string>)[g.phase] ?? g.phase}).`)); };
  const host = () => { if (seat !== g.host) fail(() => L("Only the player who created the game can do that.", "Seul le joueur qui a créé la partie peut faire cela.")); };

  // spectators watch: they can only chat, and (as the owner) run the lobby
  if (isSpectator(g, seat) && !["setEras", "start", "chat", "rematch", "spectate"].includes(a.type))
    fail(() => L("You're watching this game, so you can't play.", "Vous regardez cette partie : vous ne pouvez pas jouer."));
  switch (a.type) {
    case "spectate": {
      need("lobby"); host();
      const s = g.seats.find((x) => x.seat === seat)!;
      if (!!s.spectator === a.on) return;
      s.spectator = a.on;
      log(g, "game", () => (a.on ? L(`${p.name} will watch this game.`, `${p.name} va regarder cette partie.`) : L(`${p.name} will play.`, `${p.name} va jouer.`)), seat);
      return;
    }
    case "setEras": {
      need("lobby"); host();
      const known = new Set(allEras(r).map((e) => e.era));
      const eras = [...new Set(a.eras)].filter((e) => known.has(e));
      g.eras = eras;
      return;
    }
    case "start": {
      need("lobby"); host();
      const n = players(g).length;
      if (n < MIN_PLAYERS) fail(() => L(`You need at least ${MIN_PLAYERS} players.`, `Il faut au moins ${MIN_PLAYERS} joueurs.`));
      if (g.eras.length !== n + 1) fail(() => L(`Choose ${n + 1} Eras for ${n} players (you have ${g.eras.length}).`, `Choisissez ${n + 1} époques pour ${n} joueurs (vous en avez ${g.eras.length}).`));
      const deck: CardInst[] = [];
      for (const c of r.cards) {
        if (c.era !== "N/A" && !g.eras.includes(c.era)) continue;
        for (let k = 0; k < c.copies; k++) deck.push({ uid: `c${g.nextUid++}`, card: c.id });
      }
      g.deck = shuffle(r, deck);
      g.version = r.version;
      g.turn = 1;
      g.events = [];
      ev(g, "game_start", undefined, { players: players(g).map((x) => ({ seat: x.seat, name: x.name })), spectators: g.seats.filter((x) => x.spectator).map((x) => ({ seat: x.seat, name: x.name })), host: g.host, eras: g.eras, deckSize: deck.length, cardsVersion: r.version, lastTurn: g.lastTurn, startingGold: players(g)[0]?.gold });
      log(g, "game", () => L(`Game started with ${players(g).map((p) => p.name).join(", ")}. Eras: ${g.eras.join(", ")}. Deck: ${deck.length} artefacts.`,
        `La partie commence avec ${players(g).map((p) => p.name).join(", ")}. Époques : ${g.eras.map((e) => eraLabel(e)).join(", ")}. Pioche : ${deck.length} artéfacts.`));
      startTurn(r, g);
      return;
    }
    case "place": {
      need("draw");
      if (g.drawEnding) fail(() => L("Every card is already placed.", "Toutes les cartes sont déjà placées."));
      const ids = new Set(a.reserve);
      if ([...ids].some((u) => !p.drawn.some((c) => c.uid === u))) fail(() => L("You can only hide cards you just drew.", "Vous ne pouvez cacher que des cartes que vous venez de piocher."));
      if (p.reserve.length + ids.size > RESERVE_LIMIT) fail(() => L(`Your reserve holds ${RESERVE_LIMIT} artefacts (${RESERVE_LIMIT - p.reserve.length} free).`, `Votre réserve contient ${RESERVE_LIMIT} artéfacts au maximum (${RESERVE_LIMIT - p.reserve.length} ${plural(RESERVE_LIMIT - p.reserve.length, "place libre", "places libres")}).`));
      p.pendingReserve = [...ids];
      p.placed = true;
      log(g, "game", () => L(`${p.name} is ready.`, `${p.name} est prêt.`), seat);
      advance(r, g);
      return;
    }
    case "unplace": {
      need("draw");
      if (g.drawEnding) fail(() => L("Every card is already placed.", "Toutes les cartes sont déjà placées."));
      p.placed = false;
      log(g, "game", () => L(`${p.name} is changing their placement.`, `${p.name} modifie son placement.`), seat);
      return;
    }
    case "reveal": {
      need("trade");
      const i = p.reserve.findIndex((c) => c.uid === a.uid);
      if (i < 0) fail(() => L("That artefact isn't in your reserve.", "Cet artéfact n'est pas dans votre réserve."));
      // revealing while a Spymaster's Mirror is waiting for you answers it
      const asked = p.pending.find((q) => q.kind === "revealOne");
      if (asked) { resolvePending(r, g, p, { type: "resolve", id: asked.id, uid: a.uid }); return; }
      const [c] = p.reserve.splice(i, 1);
      p.history[c.uid] = { ...(p.history[c.uid] ?? { obtainedTurn: g.turn, byTrade: false }), revealedTurn: g.turn };
      log(g, "game", () => L(`${p.name} revealed ${cardName(r, c)}.`, `${p.name} a révélé ${cardName(r, c)}.`), seat);
      ev(g, "revealed", seat, { card: c.card, why: "chose to" });
      putOnDisplay(r, g, p, c);
      checkOffers(r, g);
      return;
    }
    case "doneTrading": {
      need("trade");
      if (a.done && p.pending.length) fail(() => L("First answer what's waiting for you.", "Répondez d'abord à ce qui vous attend."));
      p.doneTrading = a.done;
      log(g, "game", () => (a.done ? L(`${p.name} is ready.`, `${p.name} est prêt.`) : L(`${p.name} is trading again.`, `${p.name} reprend les échanges.`)), seat);
      advance(r, g);
      return;
    }
    case "setSale": {
      need("sell");
      if (p.locked) fail(() => L("Unlock your sale to change it.", "Déverrouillez votre vente pour la modifier."));
      const mine = new Set(hand(p).map((c) => c.uid));
      const all = walkSale(a.sale);
      for (const { node } of all) {
        const owned = hand(p).find((c) => c.uid === node.uid);
        if (!owned || !mine.has(node.uid)) fail(() => L("You can only sell artefacts from your hand.", "Vous ne pouvez vendre que des artéfacts de votre main."));
        if (owned!.card !== node.card) fail(() => L("That artefact isn't what you said it was.", "Cet artéfact n'est pas celui que vous avez indiqué."));
      }
      // Two-Set Rule and keyword problems are allowed while building; they block locking in.
      p.sale = a.sale; // trade facts (first trade, partners, count) are tracked by the server
      return;
    }
    case "lock": {
      need("sell");
      if (a.locked) {
        const problems = () => saleProblems(p.sale, r.catalog);
        if (problems().length) fail(() => problems()[0]);
      }
      p.locked = a.locked;
      log(g, "game", () => (a.locked ? L(`${p.name} is ready to sell.`, `${p.name} est prêt à vendre.`) : L(`${p.name} is changing their sale.`, `${p.name} modifie sa vente.`)), seat);
      advance(r, g);
      return;
    }
    case "setChoices": {
      need("results");
      if (p.confirmed) fail(() => L("Un-confirm to change your choices.", "Annulez votre confirmation pour modifier vos choix."));
      p.choices = a.choices ?? {};
      p.manual = a.manual ?? {};
      return;
    }
    case "forceReady": {
      host();
      if (!["draw", "trade", "sell", "actions", "results"].includes(g.phase)) fail(() => L("There's nothing to wait for right now.", "Il n'y a rien à attendre pour le moment."));
      forceReady(r, g, p);
      return;
    }
    case "act": {
      need("actions");
      actStep(r, g, p, a.key, a.answer);
      advance(r, g);
      return;
    }
    case "confirm": {
      need("results");
      p.confirmed = a.confirmed;
      advance(r, g);
      return;
    }
    case "manual": {
      need("draw", "trade", "sell", "actions", "results");
      const reason = a.reason?.trim();
      if (!reason) fail(() => L("Say why (it goes in the log).", "Indiquez pourquoi (c'est noté dans le journal)."));
      const uid = "uid" in a.tool ? a.tool.uid : undefined;
      const card = uid ? [...hand(p), ...g.discard].find((c) => c.uid === uid)?.card : undefined;
      const before = { reserve: p.reserve.length, display: p.display.length };
      manual(r, g, p, a.tool, reason);
      const drewInto = a.tool.kind === "drawExtra" ? (a.tool.to === "reserve" ? p.reserve[before.reserve] : p.display[before.display])?.card : undefined;
      ev(g, "manual", seat, { tool: a.tool.kind, ...a.tool, ...(card ? { card } : {}), ...(drewInto ? { drew: drewInto } : {}), uid: undefined, reason });
      return;
    }
    case "chat": {
      const text = a.text?.trim().slice(0, 500);
      if (text) { log(g, "chat", `${p.name}: ${text}`, seat); ev(g, "chat", seat, { text }); }
      return;
    }
    case "offer": return makeOffer(r, g, p, a);
    case "cancelOffer": {
      const o = openOffer(g, a.id);
      if (o.from !== seat) fail(() => L("Only the player who made an offer can cancel it.", "Seul le joueur qui a fait une offre peut l'annuler."));
      o.status = "cancelled";
      ev(g, "offer_closed", seat, { offer: o.id, status: "withdrawn" });
      log(g, "game", () => L(`${p.name} withdrew an offer to ${nameOf(g, o.to)}.`, `${p.name} a retiré une offre faite à ${nameOf(g, o.to)}.`), seat);
      return;
    }
    case "declineOffer": {
      const o = openOffer(g, a.id);
      if (o.to !== seat) fail(() => L("That offer isn't for you.", "Cette offre ne vous est pas destinée."));
      o.status = "declined";
      ev(g, "offer_closed", seat, { offer: o.id, status: "declined" });
      g.offerBlocks[`${o.from}>${o.to}`] = Date.now() + OFFER_COOLDOWN_MS;
      log(g, "game", () => L(`${p.name} declined ${nameOf(g, o.from)}'s offer.`, `${p.name} a refusé l'offre de ${nameOf(g, o.from)}.`), seat);
      return;
    }
    case "acceptOffer": return acceptOffer(r, g, p, a.id);
    case "ability": return useAbility(r, g, p, a.uid, a.target);
    case "resolve": return resolvePending(r, g, p, a);
    case "rematch": {
      need("finished"); host();
      rematch(g);
      return;
    }
  }
}

// ---------------- trading ----------------

const sum = (n: unknown) => Math.max(0, Math.floor(Number(n) || 0));

/** After a player declines your offer, you wait this long before proposing to them again. */
export const OFFER_COOLDOWN_MS = 15_000;

function openOffer(g: GameState, id: string): Offer {
  if (g.phase !== "trade") fail(() => L("Trading is over.", "La phase d'échange est terminée."));
  const o = g.offers.find((x) => x.id === id) ?? fail(() => L("No such offer.", "Cette offre n'existe pas."));
  if (o.status !== "open") fail(() => (lang() === "fr" ? o.reasonFr : o.reason) ?? L(`That offer was ${o.status}.`, `Cette offre a été ${({ accepted: "acceptée", declined: "refusée", cancelled: "annulée", void: "annulée" } as Record<string, string>)[o.status] ?? o.status}.`));
  return o;
}

/** Why an offer can't happen any more, or null if it still can. */
function offerProblem(g: GameState, o: Offer): (() => string) | null {
  const a = g.players[o.from], b = g.players[o.to];
  if (!a || !b) return () => L("A player left.", "Un joueur est parti.");
  const inZone = (zone: CardInst[], uids: string[]) => uids.every((u) => zone.some((c) => c.uid === u));
  if (!inZone(a.display, o.give.display)) return () => L(`${a.name} no longer has those cards on display.`, `${a.name} n'a plus ces cartes en vitrine.`);
  if (!inZone(a.reserve, o.give.reserve)) return () => L(`${a.name} no longer has those cards in reserve.`, `${a.name} n'a plus ces cartes en réserve.`);
  if (!inZone(b.display, o.ask.display)) return () => L(`${b.name} no longer has those cards on display.`, `${b.name} n'a plus ces cartes en vitrine.`);
  if (a.gold < o.give.gold) return () => L(`${a.name} doesn't have ${o.give.gold} gold.`, `${a.name} n'a pas ${o.give.gold} or.`);
  if (b.gold < o.ask.gold) return () => L(`${b.name} doesn't have ${o.ask.gold} gold.`, `${b.name} n'a pas ${o.ask.gold} or.`);
  // face-down cards land in the receiver's reserve, which must have room
  if (b.reserve.length + o.give.reserve.length > RESERVE_LIMIT) return () => L(`${b.name}'s reserve would hold more than ${RESERVE_LIMIT}. They can reveal a card to make room.`, `La réserve de ${b.name} dépasserait ${RESERVE_LIMIT} artéfacts. Ce joueur peut révéler une carte pour faire de la place.`);
  return null;
}

/** Voids every open offer that can no longer happen. Called after anything moves. */
function checkOffers(r: Rules, g: GameState) {
  for (const o of g.offers) {
    if (o.status !== "open") continue;
    const why = offerProblem(g, o);
    if (why) { o.status = "void"; setReason(o, why); ev(g, "offer_closed", o.from, { offer: o.id, status: "void", reason: o.reason }); }
  }
  void r;
}

function makeOffer(r: Rules, g: GameState, p: PlayerState, a: Extract<Action, { type: "offer" }>) {
  if (g.phase !== "trade") fail(() => L("You can only trade during the trading phase.", "Vous ne pouvez échanger que pendant la phase d'échange."));
  const q = (isSpectator(g, a.to) ? undefined : g.players[a.to]) ?? fail(() => L("No such player.", "Ce joueur n'existe pas."));
  if (q === p) fail(() => L("Choose another player.", "Choisissez un autre joueur."));
  const give: OfferGive = { display: [...new Set(a.give?.display ?? [])], reserve: [...new Set(a.give?.reserve ?? [])], gold: sum(a.give?.gold) };
  const ask: OfferAsk = { display: [...new Set(a.ask?.display ?? [])], gold: sum(a.ask?.gold) };
  if (!give.display.length && !give.reserve.length && !give.gold && !ask.display.length && !ask.gold) fail(() => L("Put something in the trade.", "Mettez quelque chose dans l'échange."));
  if (!ask.display.every((u) => q.display.some((c) => c.uid === u))) fail(() => L("You can only ask for cards on display. Reserve cards can be offered face down, never asked for.", "Vous ne pouvez demander que des cartes en vitrine. Les cartes en réserve peuvent être offertes face cachée, jamais demandées."));
  const wait = (g.offerBlocks[`${p.seat}>${q.seat}`] ?? 0) - Date.now();
  if (wait > 0) fail(() => L(`${q.name} just declined your offer. You can propose again in ${Math.ceil(wait / 1000)} s.`, `${q.name} vient de refuser votre offre. Vous pourrez en proposer une autre dans ${Math.ceil(wait / 1000)} s.`));
  const o: Offer = { id: `o${g.nextUid++}`, turn: g.turn, from: p.seat, to: q.seat, give, ask, note: (a.note ?? "").trim().slice(0, 200), status: "open", at: new Date().toISOString() };
  const why = offerProblem(g, o);
  if (why) fail(why);
  if (a.counterOf) {
    const old = g.offers.find((x) => x.id === a.counterOf && x.status === "open" && x.to === p.seat && x.from === q.seat);
    if (old) { old.status = "declined"; setReason(old, () => L("Countered.", "Contre-offre faite.")); o.counterOf = old.id; ev(g, "offer_closed", p.seat, { offer: old.id, status: "countered" }); }
  }
  g.offers.push(o);
  const cardOfUid = (zone: CardInst[], u: string) => zone.find((c) => c.uid === u)?.card;
  ev(g, "offer", p.seat, {
    offer: o.id, to: q.seat, ...(o.counterOf ? { counterOf: o.counterOf } : {}), note: o.note,
    give: { faceUp: give.display.map((u) => cardOfUid(p.display, u)), faceDown: give.reserve.map((u) => cardOfUid(p.reserve, u)), gold: give.gold },
    ask: { faceUp: ask.display.map((u) => cardOfUid(q.display, u)), gold: ask.gold },
    goldFrom: p.gold, goldTo: q.gold,
  });
  log(g, "game", () => (o.counterOf ? L(`${p.name} countered with an offer to ${q.name}.`, `${p.name} a fait une contre-offre à ${q.name}.`) : L(`${p.name} made an offer to ${q.name}.`, `${p.name} a fait une offre à ${q.name}.`)), p.seat);
  void r;
}

function acceptOffer(r: Rules, g: GameState, p: PlayerState, id: string) {
  const o = openOffer(g, id);
  if (o.to !== p.seat) fail(() => L("That offer isn't for you.", "Cette offre ne vous est pas destinée."));
  const why = offerProblem(g, o);
  if (why) fail(why);
  const a = g.players[o.from], b = p;
  const take = (q: PlayerState, uids: string[], zone: "display" | "reserve") => uids.map((u) => { const z = q[zone]; return z.splice(z.findIndex((c) => c.uid === u), 1)[0]; });
  const aUp = take(a, o.give.display, "display"), aDown = take(a, o.give.reserve, "reserve");
  const bUp = take(b, o.ask.display, "display"), bDown: CardInst[] = [];
  a.gold -= o.give.gold; b.gold += o.give.gold;
  b.gold -= o.ask.gold; a.gold += o.ask.gold;
  const receive = (q: PlayerState, up: CardInst[], down: CardInst[]) => {
    for (const c of [...up, ...down]) q.history[c.uid] = { obtainedTurn: g.turn, byTrade: true };
    q.reserve.push(...down);
    for (const c of up) putOnDisplay(r, g, q, c, true);
  };
  for (const c of [...aUp, ...aDown]) delete a.history[c.uid];
  for (const c of [...bUp, ...bDown]) delete b.history[c.uid];
  receive(b, aUp, aDown);
  receive(a, bUp, bDown);
  b.lastReceived = cardIds([...aUp, ...aDown]); // the Explorer's Golden Compass works on your latest trade
  a.lastReceived = cardIds([...bUp, ...bDown]);
  const first = !g.firstTrade;
  const commission = first ? 50 * g.turn : 0;
  if (first) { a.gold += commission; b.gold += commission; g.firstTrade = { a: a.seat, b: b.seat, amount: commission }; }
  for (const [x, y] of [[a, b], [b, a]] as const) {
    x.facts.trades += 1;
    if (!x.facts.tradedWith.includes(y.seat)) x.facts.tradedWith.push(y.seat);
    if (first) x.facts.firstTrade = true;
    x.stats.trades += 1;
  }
  o.status = "accepted";
  ev(g, "offer_closed", b.seat, { offer: o.id, status: "accepted" });
  ev(g, "trade", undefined, {
    offer: o.id, a: a.seat, b: b.seat, first, commission,
    aGave: { faceUp: cardIds(aUp), faceDown: cardIds(aDown), gold: o.give.gold }, bGave: { faceUp: cardIds(bUp), faceDown: cardIds(bDown), gold: o.ask.gold },
  });
  g.trades.push({ n: g.trades.length + 1, turn: g.turn, a: a.seat, b: b.seat, first, commission,
    aGave: { display: aUp, faceDown: aDown.length, gold: o.give.gold }, bGave: { display: bUp, faceDown: bDown.length, gold: o.ask.gold }, at: new Date().toISOString() });
  const gave = (up: CardInst[], down: number, gold: number) => [up.length ? names(r, up) : "", down ? L(`${down} face-down artefact${down > 1 ? "s" : ""}`, `${down} artéfact${down > 1 ? "s" : ""} face cachée`) : "", gold ? L(`${gold} gold`, `${gold} or`) : ""].filter(Boolean).join(", ") || L("nothing", "rien");
  log(g, "game", () => L(`${a.name} and ${b.name} traded. ${a.name} gave ${gave(aUp, aDown.length, o.give.gold)}; ${b.name} gave ${gave(bUp, bDown.length, o.ask.gold)}.${first ? ` First trade of the turn: +${commission} gold each.` : ""}`,
    `${a.name} et ${b.name} ont échangé. ${a.name} a donné ${gave(aUp, aDown.length, o.give.gold)} ; ${b.name} a donné ${gave(bUp, bDown.length, o.ask.gold)}.${first ? ` Premier échange du tour : +${commission} or chacun.` : ""}`));
  checkOffers(r, g);
}

/** Puts a card on someone's display; Mummy's Mask destroys itself when that happens. */
function putOnDisplay(r: Rules, g: GameState, p: PlayerState, c: CardInst, _byTrade = false) {
  if (c.card === "mummys_mask") {
    g.discard.push(c);
    delete p.history[c.uid];
    p.destroyedThisTurn += 1; // counts for the Devouring Idol
    ev(g, "displayed_and_destroyed", p.seat, { card: c.card });
    log(g, "game", () => L(`${p.name}'s ${idName(r, "mummys_mask")} was put on display and destroyed itself.`, `Le ${idName(r, "mummys_mask")} de ${p.name} a été mis en vitrine et s'est détruit.`), p.seat);
    return;
  }
  p.display.push(c);
}

// ---------------- card abilities used during trading ----------------

const ABILITIES = new Set(["captain_kidds_lost_treasure", "explorers_golden_compass", "omen_stone", "shadow_double", "spymasters_mirror", "shadow_purse"]);

function useAbility(r: Rules, g: GameState, p: PlayerState, uid: string, target?: string) {
  if (g.phase !== "trade") fail(() => L("Card abilities are used during the trading phase.", "Les pouvoirs des cartes s'utilisent pendant la phase d'échange."));
  if (p.pending.length) fail(() => L("First answer what's waiting for you.", "Répondez d'abord à ce qui vous attend."));
  const inReserve = p.reserve.find((c) => c.uid === uid);
  const c = inReserve ?? p.display.find((x) => x.uid === uid) ?? fail(() => L("That artefact isn't in your hand.", "Cet artéfact n'est pas dans votre main."));
  if (!ABILITIES.has(c.card)) fail(() => L(`${cardName(r, c)} has no ability to use now.`, `${cardName(r, c)} n'a pas de pouvoir à utiliser maintenant.`));
  const destroySelf = () => { takeFromHand(p, uid); delete p.history[uid]; g.discard.push(c); p.destroyedThisTurn += 1; };
  const drawN = (n: number) => { const out: CardInst[] = []; for (let k = 0; k < n; k++) { const d = drawOne(g); if (!d) break; p.history[d.uid] = { obtainedTurn: g.turn, byTrade: false, drawnTurn: g.turn }; out.push(d); } return out; };
  const revealSelf = () => { takeFromHand(p, uid); p.history[uid] = { ...(p.history[uid] ?? { obtainedTurn: g.turn, byTrade: false }), revealedTurn: g.turn }; putOnDisplay(r, g, p, c); };

  switch (c.card) {
    case "captain_kidds_lost_treasure": {
      destroySelf();
      g.lostTreasures = (g.lostTreasures ?? 0) + 1; // the separate pile every Lost Treasure counts
      const cards = drawN(2);
      if (cards.length) p.pending.push({ id: `q${g.nextUid++}`, kind: "place", source: c.card, cards });
      ev(g, "ability", p.seat, { card: c.card, drew: cardIds(cards), pile: g.lostTreasures });
      log(g, "game", () => L(`${p.name} destroyed ${cardName(r, c)} to draw ${cards.length} artefact${cards.length === 1 ? "" : "s"}. Lost Treasures destroyed this way: ${g.lostTreasures}.`,
        `${p.name} a détruit le ${cardName(r, c)} pour piocher ${cards.length} artéfact${cards.length > 1 ? "s" : ""}. Trésors Perdus détruits ainsi : ${g.lostTreasures}.`), p.seat);
      break;
    }
    case "explorers_golden_compass": {
      // after a trade: an artefact you received in your latest trade this turn, then an artefact from its Set, searched for in the deck
      const got = p.lastReceived ?? [];
      if (!got.length) fail(() => L(`Use the ${cardName(r, c)} right after a trade in which you received an artefact.`, `Utilisez la ${cardName(r, c)} juste après un échange où vous avez reçu un artéfact.`));
      if (!target || !got.includes(target)) fail(() => L(`Choose an artefact you received in that trade (${got.map((id) => idName(r, id)).join(", ")}).`, `Choisissez un artéfact reçu lors de cet échange (${got.map((id) => idName(r, id)).join(", ")}).`));
      const set = r.catalog.get(target!)?.set ?? "";
      destroySelf();
      const options = [...new Set(g.deck.filter((x) => r.catalog.get(x.card)?.set === set).map((x) => x.card))];
      if (options.length) p.pending.push({ id: `q${g.nextUid++}`, kind: "search", source: c.card, set, options });
      else g.deck = shuffle(r, g.deck);
      ev(g, "ability", p.seat, { card: c.card, received: target, set, found: options });
      log(g, "game", () => L(`${p.name} destroyed ${cardName(r, c)} to search the deck for an artefact from the ${set} Set${options.length ? "" : ": there is none"}.`,
        `${p.name} a détruit la ${cardName(r, c)} pour chercher dans la pioche un artéfact de la collection ${set}${options.length ? "" : " : il n'y en a aucun"}.`), p.seat);
      break;
    }
    case "omen_stone": {
      destroySelf();
      const cards = drawN(3);
      if (cards.length) p.pending.push({ id: `q${g.nextUid++}`, kind: "keepOne", source: "omen_stone", cards });
      ev(g, "ability", p.seat, { card: c.card, drew: cardIds(cards) });
      log(g, "game", () => L(`${p.name} destroyed ${cardName(r, c)} and drew ${cards.length}: one goes on display, the rest are destroyed.`, `${p.name} a détruit la ${cardName(r, c)} et pioché ${cards.length} artéfacts : un va en vitrine, les autres sont détruits.`), p.seat);
      break;
    }
    case "shadow_double": {
      destroySelf();
      const back = [...p.reserve.splice(0), ...p.display.splice(0)];
      for (const x of back) delete p.history[x.uid];
      g.deck = shuffle(r, [...g.deck, ...back]);
      const cards = drawN(9);
      if (cards.length) p.pending.push({ id: `q${g.nextUid++}`, kind: "place", source: "shadow_double", cards });
      ev(g, "ability", p.seat, { card: c.card, shuffledBack: cardIds(back), drew: cardIds(cards) });
      log(g, "game", () => L(`${p.name} used ${cardName(r, c)}: ${back.length} artefacts shuffled into the deck, ${cards.length} new ones drawn.`, `${p.name} a utilisé la ${cardName(r, c)} : ${back.length} artéfacts remis dans la pioche, ${cards.length} nouveaux piochés.`), p.seat);
      break;
    }
    case "spymasters_mirror": {
      if (!inReserve) fail(() => L(`${cardName(r, c)} has to be in your reserve.`, `Le ${cardName(r, c)} doit être dans votre réserve.`));
      revealSelf();
      const hit = players(g).filter((q) => q !== p && q.reserve.length);
      for (const q of hit) q.pending.push({ id: `q${g.nextUid++}`, kind: "revealOne", source: "spymasters_mirror", by: p.seat });
      ev(g, "ability", p.seat, { card: c.card, mustReveal: hit.map((q) => q.seat) });
      log(g, "game", () => L(`${p.name} revealed ${cardName(r, c)}: ${hit.length ? `${hit.map((q) => q.name).join(", ")} must each reveal one artefact from their reserve` : "nobody has anything in reserve"}.`,
        `${p.name} a révélé le ${cardName(r, c)} : ${hit.length ? `${hit.map((q) => q.name).join(", ")} ${hit.length > 1 ? "doivent chacun" : "doit"} révéler un artéfact de sa réserve` : "personne n'a rien en réserve"}.`), p.seat);
      break;
    }
    case "shadow_purse": {
      if (!inReserve) fail(() => L(`${cardName(r, c)} has to be in your reserve.`, `La ${cardName(r, c)} doit être dans votre réserve.`));
      const ft = g.firstTrade ?? fail(() => L("There hasn't been a first trade this turn yet.", "Il n'y a pas encore eu de premier échange ce tour-ci."));
      if (ft.a === p.seat || ft.b === p.seat) fail(() => L("You were in the first trade.", "Vous avez participé au premier échange."));
      if (ft.stolenBy) fail(() => L(`${nameOf(g, ft.stolenBy!)} already stole that commission.`, `${nameOf(g, ft.stolenBy!)} a déjà volé cette commission.`));
      if (target !== ft.a && target !== ft.b) fail(() => L(`Choose ${nameOf(g, ft.a)} or ${nameOf(g, ft.b)}.`, `Choisissez ${nameOf(g, ft.a)} ou ${nameOf(g, ft.b)}.`));
      const victim = g.players[target!];
      const amount = Math.min(ft.amount, victim.gold);
      revealSelf();
      victim.gold -= amount;
      p.gold += amount;
      ft.stolenBy = p.seat;
      ev(g, "ability", p.seat, { card: c.card, from: victim.seat, amount });
      log(g, "game", () => L(`${p.name} revealed ${cardName(r, c)} and stole ${amount} gold (the First Trade Commission) from ${victim.name}.`, `${p.name} a révélé la ${cardName(r, c)} et volé ${amount} or (la commission du premier échange) à ${victim.name}.`), p.seat);
      break;
    }
  }
  checkOffers(r, g);
}

function resolvePending(r: Rules, g: GameState, p: PlayerState, a: Extract<Action, { type: "resolve" }>) {
  const i = p.pending.findIndex((x) => x.id === a.id);
  if (i < 0) fail(() => L("That's already been answered.", "Vous y avez déjà répondu."));
  const q = p.pending[i];
  switch (q.kind) {
    case "place": {
      const ids = new Set(a.reserve ?? []);
      if ([...ids].some((u) => !q.cards.some((c) => c.uid === u))) fail(() => L("Choose among the new cards.", "Choisissez parmi les nouvelles cartes."));
      if (p.reserve.length + ids.size > RESERVE_LIMIT) fail(() => L(`Your reserve holds ${RESERVE_LIMIT} artefacts (${RESERVE_LIMIT - p.reserve.length} free).`, `Votre réserve contient ${RESERVE_LIMIT} artéfacts au maximum (${RESERVE_LIMIT - p.reserve.length} ${plural(RESERVE_LIMIT - p.reserve.length, "place libre", "places libres")}).`));
      for (const c of q.cards) { if (ids.has(c.uid)) p.reserve.push(c); else putOnDisplay(r, g, p, c); }
      const up = q.cards.filter((c) => !ids.has(c.uid));
      ev(g, "answered", p.seat, { kind: "place", source: q.source, reserve: q.cards.filter((c) => ids.has(c.uid)).map((c) => c.card), display: up.map((c) => c.card) });
      log(g, "game", () => L(`${p.name} put ${ids.size} in reserve and ${up.length} on display`, `${p.name} a mis ${ids.size} en réserve et ${up.length} en vitrine`) + `${up.length ? ` (${names(r, up)})` : ""} (${idName(r, q.source)}).`, p.seat);
      break;
    }
    case "keepOne": {
      const keep = q.cards.find((c) => c.uid === a.uid) ?? fail(() => L("Choose one of the drawn artefacts.", "Choisissez un des artéfacts piochés."));
      for (const c of q.cards) if (c !== keep) { g.discard.push(c); delete p.history[c.uid]; p.destroyedThisTurn += c.card === "royal_doubloons" ? 4 : 1; }
      putOnDisplay(r, g, p, keep);
      ev(g, "answered", p.seat, { kind: "keepOne", source: q.source, kept: keep.card, destroyed: q.cards.filter((c) => c !== keep).map((c) => c.card) });
      log(g, "game", () => L(`${p.name} kept ${cardName(r, keep)} from ${idName(r, q.source)} and destroyed the other ${q.cards.length - 1}.`, `${p.name} a gardé ${cardName(r, keep)} (${idName(r, q.source)}) et détruit les ${q.cards.length - 1} autres.`), p.seat);
      break;
    }
    case "revealOne": {
      const j = p.reserve.findIndex((c) => c.uid === a.uid);
      if (j < 0) fail(() => L("Choose an artefact from your reserve.", "Choisissez un artéfact de votre réserve."));
      const [c] = p.reserve.splice(j, 1);
      p.history[c.uid] = { ...(p.history[c.uid] ?? { obtainedTurn: g.turn, byTrade: false }), revealedTurn: g.turn };
      log(g, "game", () => L(`${p.name} revealed ${cardName(r, c)}`, `${p.name} a révélé ${cardName(r, c)}`) + ` (${idName(r, q.source)}).`, p.seat);
      ev(g, "revealed", p.seat, { card: c.card, why: q.source, by: q.by });
      putOnDisplay(r, g, p, c);
      break;
    }
    case "search": {
      const k = g.deck.findIndex((x) => x.card === a.card);
      if (!a.card || !q.options.includes(a.card) || k < 0) fail(() => L("Choose one of the artefacts found in the deck.", "Choisissez un des artéfacts trouvés dans la pioche."));
      const [found] = g.deck.splice(k, 1);
      g.deck = shuffle(r, g.deck);
      p.history[found.uid] = { obtainedTurn: g.turn, byTrade: false, drawnTurn: g.turn };
      p.pending.push({ id: `q${g.nextUid++}`, kind: "place", source: q.source, cards: [found] });
      ev(g, "answered", p.seat, { kind: "search", source: q.source, drew: found.card });
      log(g, "game", () => L(`${p.name} drew an artefact from the deck and shuffled it (${idName(r, q.source)}).`, `${p.name} a pioché un artéfact dans la pioche et l'a mélangée (${idName(r, q.source)}).`), p.seat);
      break;
    }
    case "destroy": {
      const uids = [...new Set(a.uids ?? [])];
      if (uids.length !== q.count) fail(() => L(`Choose ${q.count} artefacts to destroy.`, `Choisissez ${q.count} artéfacts à détruire.`));
      if (uids.some((u) => !hand(p).some((c) => c.uid === u))) fail(() => L("Choose artefacts from your hand.", "Choisissez des artéfacts de votre main."));
      const gone: string[] = [];
      for (const u of uids) {
        const c = takeFromHand(p, u);
        delete p.history[c.uid];
        g.discard.push(c);
        gone.push(c.card);
        p.destroyedThisTurn += c.card === "royal_doubloons" ? 4 : 1;
      }
      ev(g, "answered", p.seat, { kind: "destroy", source: q.source, destroyed: gone });
      log(g, "game", () => L(`${p.name} destroyed ${names(r, uids.map((u, k) => ({ uid: u, card: gone[k] })))}`, `${p.name} a détruit ${names(r, uids.map((u, k) => ({ uid: u, card: gone[k] })))}`) + ` (${idName(r, q.source)}).`, p.seat);
      break;
    }
  }
  p.pending.splice(i, 1);
  checkOffers(r, g);
  advance(r, g);
}

/** The host unsticks the game: every unanswered card question gets a default answer, and everyone is made ready for
 * the current phase (an invalid sale becomes an empty one; an Eye of Ra nobody picked for destroys the lowest base value). */
function forceReady(r: Rules, g: GameState, by: PlayerState) {
  const start = g.phase;
  const forced = new Set<string>();
  const base = (c: CardInst) => r.catalog.get(c.card)?.baseValue ?? 0;
  for (let round = 0; round < 4 && g.phase === start; round++) {
    // default answers to card questions
    for (const q of players(g)) for (let k = 0; k < 10 && q.pending.length; k++) {
      const x = q.pending[0];
      forced.add(q.name);
      const answer = x.kind === "place" ? { reserve: [] }
        : x.kind === "keepOne" ? { uid: [...x.cards].sort((a, b) => base(b) - base(a))[0]?.uid }
        : x.kind === "revealOne" ? { uid: q.reserve[0]?.uid }
        : x.kind === "search" ? { card: x.options[0] }
        : { uids: [...hand(q)].sort((a, b) => base(a) - base(b)).slice(0, x.count).map((c) => c.uid) };
      try { resolvePending(r, g, q, { type: "resolve", id: x.id, ...answer }); } catch { q.pending.shift(); }
    }
    if (g.phase !== start) break;
    // Step 2: every priority action still waiting gets its default answer, one priority at a time
    for (let k = 0; k < 20 && g.phase === "actions"; k++) {
      const open = computeResults(r, g).players.flatMap((pr) => pr.actions.filter((x) => !x.done && x.priority === g.actionLevel).map((x) => ({ q: g.players[pr.id], x })));
      if (!open.length) { advance(r, g); continue; }
      for (const { q, x } of open) {
        forced.add(q.name);
        try { actStep(r, g, q, x.key, defaultAction(r, g, q, x.kind, x.key)); } catch { q.actions[x.key] = x.kind === "yinyang" ? false : x.kind === "torch" ? { drew: q.torchDrawn[x.uid] ?? [], destroy: [] } : []; q.actionOrder.push(x.key); }
      }
      advance(r, g);
    }
    if (g.phase !== start) break;
    // everyone ready for this phase
    for (const q of players(g)) {
      if (g.phase === "draw" && !q.placed) { q.pendingReserve = []; q.placed = true; forced.add(q.name); }
      if (g.phase === "trade" && !q.doneTrading) { q.doneTrading = true; forced.add(q.name); }
      if (g.phase === "sell" && !q.locked) {
        const held = new Set(hand(q).map((c) => c.uid));
        if (walkSale(q.sale).some((w) => !held.has(w.node.uid)) || saleProblems(q.sale, r.catalog).length) q.sale = [];
        q.locked = true; forced.add(q.name);
      }
      if (g.phase === "results" && !q.confirmed) { q.confirmed = true; forced.add(q.name); }
    }
    advance(r, g);
  }
  const who = [...forced].join(", ");
  ev(g, "forced_ready", by.seat, { phase: start, players: [...forced] });
  log(g, "game", () => (who ? L(`${by.name} made everyone ready (${who} hadn't finished).`, `${by.name} a rendu tout le monde prêt (${who} n'avai${forced.size > 1 ? "ent" : "t"} pas fini).`) : L(`${by.name} made everyone ready.`, `${by.name} a rendu tout le monde prêt.`)), by.seat);
}

function rematch(g: GameState) {
  g.phase = "lobby"; g.turn = 0; g.deck = []; g.discard = []; g.turns = []; g.winners = [];
  g.offers = []; g.trades = []; g.nextDraw = noNextDraw(); g.firstTrade = null; g.offerBlocks = {}; g.events = [];
  for (const s of g.seats) g.players[s.seat] = newPlayer(s.seat, s.name);
  log(g, "game", () => L("New game with the same players. The host can pick the Eras and start.", "Nouvelle partie avec les mêmes joueurs. L'hôte peut choisir les époques et lancer la partie."));
}


function manual(r: Rules, g: GameState, p: PlayerState, t: ManualTool, reason: string) {
  const cardTool = ["giveCard", "moveCard", "destroy", "drawExtra", "takeFromDiscard"].includes(t.kind);
  if (cardTool && (g.phase === "sell" && p.locked)) fail(() => L("Unlock your sale before moving cards.", "Déverrouillez votre vente avant de déplacer des cartes."));
  if (cardTool && (g.phase === "results" || g.phase === "actions")) fail(() => L("Cards can't move while sales are being worked out.", "Les cartes ne peuvent pas bouger pendant le calcul des ventes."));
  const why = () => L(` (manual: ${reason})`, ` (manuel : ${reason})`);
  const room = (q: PlayerState) => q.reserve.length < RESERVE_LIMIT;
  const drop = (q: PlayerState, uid: string) => { q.sale = q.sale.filter((n) => !walkSale([n]).some((w) => w.node.uid === uid)); };

  switch (t.kind) {
    case "gold": {
      const n = Math.trunc(Number(t.amount) || 0);
      if (!n) fail(() => L("Enter an amount.", "Entrez un montant."));
      p.gold += n;
      log(g, "manual", () => (n > 0 ? L(`${p.name} took ${n} gold from the bank`, `${p.name} a pris ${n} or à la banque`) : L(`${p.name} paid ${-n} gold to the bank`, `${p.name} a payé ${-n} or à la banque`)) + `${why()}.`, p.seat);
      return;
    }
    case "giveGold": {
      const q = (isSpectator(g, t.to) ? undefined : g.players[t.to]) ?? fail(() => L("No such player.", "Ce joueur n'existe pas."));
      const n = Math.trunc(Number(t.amount) || 0);
      if (n <= 0) fail(() => L("Enter an amount to give.", "Entrez un montant à donner."));
      if (n > p.gold) fail(() => L("You don't have that much gold.", "Vous n'avez pas autant d'or."));
      p.gold -= n;
      q.gold += n;
      log(g, "manual", () => L(`${p.name} gave ${n} gold to ${q.name}`, `${p.name} a donné ${n} or à ${q.name}`) + `${why()}.`, p.seat);
      return;
    }
    case "giveCard": {
      const q = (isSpectator(g, t.to) ? undefined : g.players[t.to]) ?? fail(() => L("No such player.", "Ce joueur n'existe pas."));
      if (q === p) fail(() => L("Choose another player.", "Choisissez un autre joueur."));
      if (t.faceDown && !room(q)) fail(() => L(`${q.name}'s reserve is full, so they can't take a face-down card.`, `La réserve de ${q.name} est pleine : ce joueur ne peut pas recevoir de carte face cachée.`));
      const c = takeFromHand(p, t.uid);
      drop(p, c.uid);
      delete p.history[c.uid];
      (t.faceDown ? q.reserve : q.display).push(c);
      q.history[c.uid] = { obtainedTurn: g.turn, byTrade: true };
      log(g, "manual", () => (t.faceDown ? L(`${p.name} gave a face-down artefact to ${q.name}`, `${p.name} a donné un artéfact face cachée à ${q.name}`) : L(`${p.name} gave ${cardName(r, c)} to ${q.name}`, `${p.name} a donné ${cardName(r, c)} à ${q.name}`)) + `${why()}.`, p.seat);
      return;
    }
    case "moveCard": {
      const c = takeFromHand(p, t.uid);
      if (t.to === "reserve" && !room(p)) { p.display.push(c); fail(() => L("Your reserve is full.", "Votre réserve est pleine.")); }
      (t.to === "reserve" ? p.reserve : p.display).push(c);
      if (t.to === "display") p.history[c.uid] = { ...(p.history[c.uid] ?? { obtainedTurn: g.turn, byTrade: false }), revealedTurn: g.turn };
      log(g, "manual", () => (t.to === "display" ? L(`${p.name} moved ${cardName(r, c)} to their display`, `${p.name} a mis ${cardName(r, c)} en vitrine`) : L(`${p.name} moved an artefact to their reserve`, `${p.name} a mis un artéfact en réserve`)) + `${why()}.`, p.seat);
      return;
    }
    case "destroy": {
      const c = takeFromHand(p, t.uid);
      drop(p, c.uid);
      delete p.history[c.uid];
      g.discard.push(c);
      p.destroyedThisTurn += c.card === "royal_doubloons" ? 4 : 1;
      log(g, "manual", () => L(`${p.name} destroyed ${cardName(r, c)}`, `${p.name} a détruit ${cardName(r, c)}`) + `${why()}.`, p.seat);
      return;
    }
    case "drawExtra": {
      if (t.to === "reserve" && !room(p)) fail(() => L("Your reserve is full.", "Votre réserve est pleine."));
      const c = drawOne(g) ?? fail(() => L("The deck is empty.", "La pioche est vide."));
      (t.to === "reserve" ? p.reserve : p.display).push(c);
      p.history[c.uid] = { obtainedTurn: g.turn, byTrade: false };
      log(g, "manual", () => (t.to === "reserve" ? L(`${p.name} drew an extra artefact into their reserve`, `${p.name} a pioché un artéfact de plus dans sa réserve`) : L(`${p.name} drew ${cardName(r, c)} onto their display`, `${p.name} a pioché ${cardName(r, c)} et l'a mis en vitrine`)) + `${why()}.`, p.seat);
      return;
    }
    case "takeFromDiscard": {
      if (t.to === "reserve" && !room(p)) fail(() => L("Your reserve is full.", "Votre réserve est pleine."));
      const i = g.discard.findIndex((c) => c.uid === t.uid);
      if (i < 0) fail(() => L("That artefact isn't in the discard pile.", "Cet artéfact n'est pas dans la défausse."));
      const [c] = g.discard.splice(i, 1);
      (t.to === "reserve" ? p.reserve : p.display).push(c);
      p.history[c.uid] = { obtainedTurn: g.turn, byTrade: false };
      log(g, "manual", () => L(`${p.name} took ${cardName(r, c)} from the discard pile`, `${p.name} a repris ${cardName(r, c)} dans la défausse`) + `${why()}.`, p.seat);
      return;
    }
  }
}

// ---------------- what each player sees ----------------

export function view(r: Rules, g: GameState, seat: string, connected: string[] = []): PlayerView {
  const me = g.players[seat];
  const showSales = g.phase === "results" || g.phase === "actions";
  let results: SellResult | null = null, resultsFr: SellResult | null = null;
  if (showSales) {
    try { results = computeResults(r, g); resultsFr = computeResults(r, g, "fr"); } catch { results = resultsFr = null; }
  }
  const sales: Record<string, SaleNode[]> | null = showSales ? Object.fromEntries(players(g).map((p) => [p.seat, p.sale])) : null;
  const watching = isSpectator(g, seat);
  return {
    spectating: watching,
    spectators: g.seats.filter((x) => x.spectator).map((x) => ({ seat: x.seat, name: x.name })),
    ...(watching ? { everyone: structuredClone(players(g)) } : {}),
    id: g.id, version: g.version, phase: g.phase, turn: g.turn, lastTurn: g.lastTurn, host: g.host, me: seat,
    eras: g.eras, allEras: allEras(r), deckCount: g.deck.length, discard: g.discard,
    players: players(g).map((p) => ({
      seat: p.seat, name: p.name, gold: p.gold, display: p.display, reserveCount: p.reserve.length, drawnCount: p.drawn.length,
      placed: p.placed, doneTrading: p.doneTrading, locked: p.locked, confirmed: p.confirmed, pending: p.pending.length, stats: p.stats,
    })),
    mine: structuredClone(me),
    results, resultsFr, sales, turns: g.turns, winners: g.winners, log: g.log, connected,
    actionLevel: g.actionLevel ?? null, lostTreasures: g.lostTreasures ?? 0,
    offers: g.offers.filter((o) => o.turn === g.turn && (watching || o.from === seat || o.to === seat)).map((o): OfferView => ({
      ...o,
      // the receiver only learns how many face-down cards are offered, not which (spectators see everything)
      give: { display: o.give.display, reserve: o.from === seat || watching ? o.give.reserve : [], reserveCount: o.give.reserve.length, gold: o.give.gold },
    })),
    trades: g.trades,
    firstTrade: g.firstTrade,
    offerCooldown: Object.fromEntries(Object.entries(g.offerBlocks)
      .filter(([k, until]) => k.startsWith(`${seat}>`) && until > Date.now())
      .map(([k, until]) => [k.slice(seat.length + 1), until - Date.now()])),
  };
}
