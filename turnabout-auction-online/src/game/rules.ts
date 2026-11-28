// The game itself, as pure functions. The server keeps one GameState per game and applies
// each player's actions through act(); every player only ever receives view(state, seat).
import type { Card } from "../cards/types.js";
import { sell } from "../engine/sell.js";
import type { SaleNode, SellResult } from "../engine/types.js";
import type { Action, CardInst, GameState, LogEntry, ManualTool, Phase, PlayerState, PlayerView, SaleFacts } from "./types.js";
import { effectiveCard, saleProblems, walkSale } from "./validate.js";

export const HAND_SIZE = 9;
export const RESERVE_LIMIT = 4;
export const STARTING_GOLD = 200;
export const MIN_PLAYERS = 3;

export class RuleError extends Error {}
const fail = (msg: string): never => { throw new RuleError(msg); };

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
  sale: [], facts: { firstTrade: false, tradedWith: [], trades: 0 }, locked: false, choices: {}, manual: {}, confirmed: false,
  history: {}, mapPartsSold: 0, destroyedThisTurn: 0,
});

export function createGame(r: Rules, id: string, hostName: string, token: string): GameState {
  const g: GameState = {
    id, version: r.version, createdAt: new Date().toISOString(), phase: "lobby", turn: 0, lastTurn: 5, host: "p1",
    seats: [], eras: [], deck: [], discard: [], players: {}, turns: [], winners: [], log: [], nextUid: 1,
  };
  join(g, hostName, token);
  return g;
}

/** Joins the game, or returns the existing seat for this name (reconnecting). */
export function join(g: GameState, name: string, token: string): { seat: string; token: string; rejoined: boolean } {
  const clean = name.trim().slice(0, 24);
  if (!clean) fail("Enter a name.");
  const existing = g.seats.find((s) => s.name.toLowerCase() === clean.toLowerCase());
  if (existing) return { seat: existing.seat, token: existing.token, rejoined: true };
  if (g.phase !== "lobby") fail("This game has already started. Use the name you joined with to get your seat back.");
  if (g.seats.length >= 8) fail("This game is full.");
  const seat = `p${g.seats.length + 1}`;
  g.seats.push({ seat, name: clean, token });
  g.players[seat] = newPlayer(seat, clean);
  log(g, "game", `${clean} joined.`);
  return { seat, token, rejoined: false };
}

export function seatForToken(g: GameState, token: string): string | null {
  return g.seats.find((s) => s.token === token)?.seat ?? null;
}

// ---------------- helpers ----------------

function log(g: GameState, kind: LogEntry["kind"], text: string, seat?: string) {
  g.log.push({ n: g.log.length + 1, turn: g.turn, phase: g.phase, seat, kind, text, at: new Date().toISOString() });
}
const order = (g: GameState) => g.seats.map((s) => s.seat);
const players = (g: GameState) => order(g).map((s) => g.players[s]);
const nameOf = (g: GameState, seat: string) => g.players[seat]?.name ?? seat;
const cardName = (r: Rules, c: CardInst) => r.catalog.get(c.card)?.name ?? c.card;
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
  return fail("That artefact isn't in your hand.");
}

function drawOne(g: GameState): CardInst | null {
  return g.deck.shift() ?? null;
}

// ---------------- phases ----------------

function startTurn(r: Rules, g: GameState) {
  g.phase = "draw";
  for (const p of players(g)) {
    Object.assign(p, {
      drawn: [], pendingReserve: null, placed: false, doneTrading: false, sale: [], locked: false, choices: {}, manual: {}, confirmed: false,
      facts: { firstTrade: false, tradedWith: [], trades: 0 }, destroyedThisTurn: 0,
    });
    const need = Math.max(0, HAND_SIZE - hand(p).length);
    for (let k = 0; k < need; k++) {
      const c = drawOne(g);
      if (!c) break;
      p.drawn.push(c);
      p.history[c.uid] = { obtainedTurn: g.turn, byTrade: false };
    }
    if (!p.drawn.length) { p.placed = true; p.pendingReserve = []; }
  }
  log(g, "game", `Turn ${g.turn} begins. ${players(g).map((p) => `${p.name} draws ${p.drawn.length}`).join(", ")}.`);
  if (g.deck.length === 0) log(g, "game", "The deck is empty.");
  advance(r, g);
}

/** Moves to the next phase when everyone is ready. */
function advance(r: Rules, g: GameState) {
  const ps = players(g);
  if (g.phase === "draw" && ps.every((p) => p.placed)) {
    // Everyone has chosen: all placements are revealed at the same time
    for (const p of ps) {
      const ids = new Set(p.pendingReserve ?? []);
      const toReserve = p.drawn.filter((c) => ids.has(c.uid));
      const toDisplay = p.drawn.filter((c) => !ids.has(c.uid));
      p.reserve.push(...toReserve);
      p.display.push(...toDisplay);
      p.drawn = [];
      p.pendingReserve = null;
      if (toReserve.length + toDisplay.length)
        log(g, "game", `${p.name} put ${toReserve.length} in reserve and ${toDisplay.length} on display${toDisplay.length ? ` (${names(r, toDisplay)})` : ""}.`, p.seat);
    }
    g.phase = "trade";
    log(g, "game", "Trading phase.");
  }
  if (g.phase === "trade" && ps.every((p) => p.doneTrading)) {
    g.phase = "sell";
    log(g, "game", "Selling phase.");
  }
  if (g.phase === "sell" && ps.every((p) => p.locked)) {
    g.phase = "results";
    for (const p of ps) p.confirmed = false;
    log(g, "game", `Sales revealed. ${ps.map((p) => `${p.name}: ${walkSale(p.sale).length ? names(r, walkSale(p.sale).map((w) => ({ uid: w.node.uid, card: w.node.card }))) : "nothing"}`).join(" · ")}`);
  }
  if (g.phase === "results" && ps.every((p) => p.confirmed)) finishSale(r, g);
}

/** The engine's input for the current sales. */
export function sellInput(g: GameState) {
  return {
    turn: g.turn,
    lastTurn: g.lastTurn,
    players: players(g).map((p) => {
      const sold = new Set(walkSale(p.sale).map((w) => w.node.uid));
      const state: Record<string, { obtainedThisTurn?: boolean; obtainedByTrade?: boolean; revealedThisTurn?: boolean }> = {};
      for (const uid of sold) {
        const h = p.history[uid];
        if (h) state[uid] = { obtainedThisTurn: h.obtainedTurn === g.turn, obtainedByTrade: h.byTrade, revealedThisTurn: h.revealedTurn === g.turn };
      }
      return {
        id: p.seat, gold: p.gold, sale: p.sale, kept: hand(p).filter((c) => !sold.has(c.uid)),
        firstTrade: p.facts.firstTrade, tradedWith: p.facts.tradedWith, trades: p.facts.trades,
        mapPartsSoldBefore: p.mapPartsSold, destroyedBefore: p.destroyedThisTurn, state, choices: p.choices, manual: p.manual,
      };
    }),
  };
}

export function computeResults(r: Rules, g: GameState): SellResult {
  return nameResults(g, sell(sellInput(g), r.cards));
}

function finishSale(r: Rules, g: GameState) {
  const res = computeResults(r, g);
  const record: GameState["turns"][number] = { turn: g.turn, sales: {}, goldAfter: {} };
  for (const pr of res.players) {
    const p = g.players[pr.id];
    const sold = walkSale(p.sale);
    const soldUids = new Set(sold.map((w) => w.node.uid));
    // Sold artefacts (destroyed ones too) and artefacts destroyed from the hand go to the discard pile
    for (const zone of [p.reserve, p.display]) {
      for (const c of [...zone]) {
        const destroyedFromHand = pr.destroyed.some((d) => d.from === "hand" && d.uid === c.uid);
        if (soldUids.has(c.uid) || destroyedFromHand) {
          zone.splice(zone.indexOf(c), 1);
          g.discard.push(c);
          delete p.history[c.uid];
        }
      }
    }
    p.mapPartsSold += sold.filter((w) => effectiveCard(w.node, p.sale, r.catalog).id === "treasure_map_part").length;
    p.gold += pr.total;
    record.sales[p.seat] = { cards: sold.map((w) => r.catalog.get(w.node.card)!.name), lines: pr.units.map((u) => `${u.name}: ${u.line}`), saleTotal: pr.saleTotal, total: pr.total };
    const extras = pr.gold.map((x) => `${x.source} ${x.amount >= 0 ? "+" : ""}${x.amount}`);
    log(g, "game", `${p.name} earns ${pr.total} (sale ${pr.saleTotal}${pr.cappedFrom ? `, capped from ${pr.cappedFrom}` : ""}${extras.length ? `; ${extras.join(", ")}` : ""}).`, p.seat);
    for (const d of pr.destroyed.filter((d) => d.from === "hand")) log(g, "game", `${p.name}'s ${d.name} was destroyed by ${d.by}.`, p.seat);
    for (const n of pr.nextTurn) log(g, "game", `Next turn: ${n.effect} (${n.source})`, p.seat);
  }
  for (const p of players(g)) record.goldAfter[p.seat] = p.gold;
  g.turns.push(record);

  if (g.turn >= g.lastTurn) {
    g.phase = "finished";
    const best = Math.max(...players(g).map((p) => p.gold));
    g.winners = players(g).filter((p) => p.gold === best).map((p) => p.seat);
    log(g, "game", `Game over. ${g.winners.map((s) => nameOf(g, s)).join(" and ")} win${g.winners.length > 1 ? " (a shared win)" : "s"} with ${best} gold.`);
    return;
  }
  g.turn++;
  startTurn(r, g);
}

// ---------------- actions ----------------

export function act(r: Rules, g: GameState, seat: string, a: Action): void {
  const p = g.players[seat] ?? fail("You're not in this game.");
  const need = (...phases: Phase[]) => { if (!phases.includes(g.phase)) fail(`You can't do that now (${g.phase} phase).`); };
  const host = () => { if (seat !== g.host) fail("Only the player who created the game can do that."); };

  switch (a.type) {
    case "setEras": {
      need("lobby"); host();
      const known = new Set(allEras(r).map((e) => e.era));
      const eras = [...new Set(a.eras)].filter((e) => known.has(e));
      g.eras = eras;
      return;
    }
    case "start": {
      need("lobby"); host();
      const n = g.seats.length;
      if (n < MIN_PLAYERS) fail(`You need at least ${MIN_PLAYERS} players.`);
      if (g.eras.length !== n + 1) fail(`Choose ${n + 1} Eras for ${n} players (you have ${g.eras.length}).`);
      const deck: CardInst[] = [];
      for (const c of r.cards) {
        if (c.era !== "N/A" && !g.eras.includes(c.era)) continue;
        for (let k = 0; k < c.copies; k++) deck.push({ uid: `c${g.nextUid++}`, card: c.id });
      }
      g.deck = shuffle(r, deck);
      g.version = r.version;
      g.turn = 1;
      log(g, "game", `Game started with ${players(g).map((p) => p.name).join(", ")}. Eras: ${g.eras.join(", ")}. Deck: ${deck.length} artefacts.`);
      startTurn(r, g);
      return;
    }
    case "place": {
      need("draw");
      const ids = new Set(a.reserve);
      if ([...ids].some((u) => !p.drawn.some((c) => c.uid === u))) fail("You can only hide cards you just drew.");
      if (p.reserve.length + ids.size > RESERVE_LIMIT) fail(`Your reserve holds ${RESERVE_LIMIT} artefacts (${RESERVE_LIMIT - p.reserve.length} free).`);
      p.pendingReserve = [...ids];
      p.placed = true;
      log(g, "game", `${p.name} is ready.`, seat);
      advance(r, g);
      return;
    }
    case "unplace": {
      need("draw");
      p.placed = false;
      log(g, "game", `${p.name} is changing their placement.`, seat);
      return;
    }
    case "reveal": {
      need("trade");
      const i = p.reserve.findIndex((c) => c.uid === a.uid);
      if (i < 0) fail("That artefact isn't in your reserve.");
      const [c] = p.reserve.splice(i, 1);
      p.display.push(c);
      p.history[c.uid] = { ...(p.history[c.uid] ?? { obtainedTurn: g.turn, byTrade: false }), revealedTurn: g.turn };
      log(g, "game", `${p.name} revealed ${cardName(r, c)}.`, seat);
      return;
    }
    case "doneTrading": {
      need("trade");
      p.doneTrading = a.done;
      log(g, "game", a.done ? `${p.name} is ready.` : `${p.name} is trading again.`, seat);
      advance(r, g);
      return;
    }
    case "setSale": {
      need("sell");
      if (p.locked) fail("Unlock your sale to change it.");
      const mine = new Set(hand(p).map((c) => c.uid));
      const all = walkSale(a.sale);
      for (const { node } of all) {
        const owned = hand(p).find((c) => c.uid === node.uid);
        if (!owned || !mine.has(node.uid)) fail("You can only sell artefacts from your hand.");
        if (owned!.card !== node.card) fail("That artefact isn't what you said it was.");
      }
      // Two-Set Rule and keyword problems are allowed while building; they block locking in.
      p.sale = a.sale;
      p.facts = cleanFacts(g, seat, a.facts);
      return;
    }
    case "lock": {
      need("sell");
      if (a.locked) {
        const problems = saleProblems(p.sale, r.catalog);
        if (problems.length) fail(problems[0]);
      }
      p.locked = a.locked;
      log(g, "game", a.locked ? `${p.name} is ready to sell.` : `${p.name} is changing their sale.`, seat);
      advance(r, g);
      return;
    }
    case "setChoices": {
      need("results");
      if (p.confirmed) fail("Un-confirm to change your choices.");
      p.choices = a.choices ?? {};
      p.manual = a.manual ?? {};
      return;
    }
    case "confirm": {
      need("results");
      p.confirmed = a.confirmed;
      advance(r, g);
      return;
    }
    case "manual": {
      need("draw", "trade", "sell", "results");
      const reason = a.reason?.trim();
      if (!reason) fail("Say why (it goes in the log).");
      manual(r, g, p, a.tool, reason);
      return;
    }
    case "chat": {
      const text = a.text?.trim().slice(0, 500);
      if (text) log(g, "chat", `${p.name}: ${text}`, seat);
      return;
    }
  }
}

function cleanFacts(g: GameState, seat: string, f: SaleFacts): SaleFacts {
  return {
    firstTrade: !!f?.firstTrade,
    tradedWith: [...new Set((f?.tradedWith ?? []).filter((s) => s !== seat && g.players[s]))],
    trades: Math.max(0, Math.floor(Number(f?.trades) || 0)),
  };
}

function manual(r: Rules, g: GameState, p: PlayerState, t: ManualTool, reason: string) {
  const cardTool = ["giveCard", "moveCard", "destroy", "drawExtra", "takeFromDiscard"].includes(t.kind);
  if (cardTool && (g.phase === "sell" && p.locked)) fail("Unlock your sale before moving cards.");
  if (cardTool && g.phase === "results") fail("Cards can't move while sales are being worked out.");
  const why = ` (manual: ${reason})`;
  const room = (q: PlayerState) => q.reserve.length < RESERVE_LIMIT;
  const drop = (q: PlayerState, uid: string) => { q.sale = q.sale.filter((n) => !walkSale([n]).some((w) => w.node.uid === uid)); };

  switch (t.kind) {
    case "gold": {
      const n = Math.trunc(Number(t.amount) || 0);
      if (!n) fail("Enter an amount.");
      p.gold += n;
      log(g, "manual", `${p.name} ${n > 0 ? "took" : "paid"} ${Math.abs(n)} gold ${n > 0 ? "from" : "to"} the bank${why}.`, p.seat);
      return;
    }
    case "giveGold": {
      const q = g.players[t.to] ?? fail("No such player.");
      const n = Math.trunc(Number(t.amount) || 0);
      if (n <= 0) fail("Enter an amount to give.");
      if (n > p.gold) fail("You don't have that much gold.");
      p.gold -= n;
      q.gold += n;
      log(g, "manual", `${p.name} gave ${n} gold to ${q.name}${why}.`, p.seat);
      return;
    }
    case "giveCard": {
      const q = g.players[t.to] ?? fail("No such player.");
      if (q === p) fail("Choose another player.");
      if (t.faceDown && !room(q)) fail(`${q.name}'s reserve is full, so they can't take a face-down card.`);
      const c = takeFromHand(p, t.uid);
      drop(p, c.uid);
      delete p.history[c.uid];
      (t.faceDown ? q.reserve : q.display).push(c);
      q.history[c.uid] = { obtainedTurn: g.turn, byTrade: true };
      log(g, "manual", t.faceDown ? `${p.name} gave a face-down artefact to ${q.name}${why}.` : `${p.name} gave ${cardName(r, c)} to ${q.name}${why}.`, p.seat);
      return;
    }
    case "moveCard": {
      const c = takeFromHand(p, t.uid);
      if (t.to === "reserve" && !room(p)) { p.display.push(c); fail("Your reserve is full."); }
      (t.to === "reserve" ? p.reserve : p.display).push(c);
      if (t.to === "display") p.history[c.uid] = { ...(p.history[c.uid] ?? { obtainedTurn: g.turn, byTrade: false }), revealedTurn: g.turn };
      log(g, "manual", t.to === "display" ? `${p.name} moved ${cardName(r, c)} to their display${why}.` : `${p.name} moved an artefact to their reserve${why}.`, p.seat);
      return;
    }
    case "destroy": {
      const c = takeFromHand(p, t.uid);
      drop(p, c.uid);
      delete p.history[c.uid];
      g.discard.push(c);
      p.destroyedThisTurn += c.card === "pile_of_doubloons" ? 4 : 1;
      log(g, "manual", `${p.name} destroyed ${cardName(r, c)}${why}.`, p.seat);
      return;
    }
    case "drawExtra": {
      if (t.to === "reserve" && !room(p)) fail("Your reserve is full.");
      const c = drawOne(g) ?? fail("The deck is empty.");
      (t.to === "reserve" ? p.reserve : p.display).push(c);
      p.history[c.uid] = { obtainedTurn: g.turn, byTrade: false };
      log(g, "manual", t.to === "reserve" ? `${p.name} drew an extra artefact into their reserve${why}.` : `${p.name} drew ${cardName(r, c)} onto their display${why}.`, p.seat);
      return;
    }
    case "takeFromDiscard": {
      if (t.to === "reserve" && !room(p)) fail("Your reserve is full.");
      const i = g.discard.findIndex((c) => c.uid === t.uid);
      if (i < 0) fail("That artefact isn't in the discard pile.");
      const [c] = g.discard.splice(i, 1);
      (t.to === "reserve" ? p.reserve : p.display).push(c);
      p.history[c.uid] = { obtainedTurn: g.turn, byTrade: false };
      log(g, "manual", `${p.name} took ${cardName(r, c)} from the discard pile${why}.`, p.seat);
      return;
    }
  }
}

// ---------------- what each player sees ----------------

export function view(r: Rules, g: GameState, seat: string, connected: string[] = []): PlayerView {
  const me = g.players[seat];
  const showSales = g.phase === "results";
  let results: SellResult | null = null;
  if (showSales) {
    try { results = computeResults(r, g); } catch { results = null; }
  }
  const sales: Record<string, SaleNode[]> | null = showSales ? Object.fromEntries(players(g).map((p) => [p.seat, p.sale])) : null;
  return {
    id: g.id, version: g.version, phase: g.phase, turn: g.turn, lastTurn: g.lastTurn, host: g.host, me: seat,
    eras: g.eras, allEras: allEras(r), deckCount: g.deck.length, discard: g.discard,
    players: players(g).map((p) => ({
      seat: p.seat, name: p.name, gold: p.gold, display: p.display, reserveCount: p.reserve.length, drawnCount: p.drawn.length,
      placed: p.placed, doneTrading: p.doneTrading, locked: p.locked, confirmed: p.confirmed,
    })),
    mine: structuredClone(me),
    results, sales, turns: g.turns, winners: g.winners, log: g.log, connected,
  };
}
