import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ManualEntry, PlayerResult, SaleNode } from "../../engine/types.js";
import { canAttachTo, containerSize, effectiveCard, saleProblems, walkSale } from "../../game/validate.js";
import type { Action, CardInst, ManualTool, PlayerView, PublicPlayer, SaleFacts } from "../../game/types.js";
import { catalog, ChoiceControls, eraName, HAS_CHOICE, nameOf, type Lang } from "../shared.js";
import { Back, Card, Coins, Pile, ZoomProvider } from "./cards.js";
import type { Status } from "./net.js";

type Send = (a: Action) => void;

const PHASE: Record<PlayerView["phase"], { name: string; hint: string }> = {
  lobby: { name: "Lobby", hint: "" },
  draw: { name: "Draw", hint: "Choose which new cards to hide in your reserve. Everyone's cards land on the table together." },
  trade: { name: "Trade", hint: "Make your deals out loud. Hand cards and gold over with Tools. Click a reserve card to reveal it." },
  sell: { name: "Sell", hint: "Click cards in your hand to put them up for sale. Nobody sees your sale until everyone is ready." },
  results: { name: "Results", hint: "Check every sale, make your choices, then mark yourself ready to pay out." },
  finished: { name: "Game over", hint: "" },
};

export function Table(props: { view: PlayerView; send: Send; status: Status; error: string | null; lang: Lang; setLang: (l: Lang) => void }) {
  return <ZoomProvider><TableInner {...props} /></ZoomProvider>;
}

function TableInner({ view, send, status, error, lang, setLang }: { view: PlayerView; send: Send; status: Status; error: string | null; lang: Lang; setLang: (l: Lang) => void }) {
  const [drawer, setDrawer] = useState<"log" | "tools" | null>(() => (window.innerWidth > 1400 ? "log" : null));
  const [copied, setCopied] = useState(false);
  const invite = `${location.origin}${location.pathname}#/g/${view.id}`;
  const unread = useUnread(view, drawer === "log");

  return (
    <div className={`room ${drawer ? "with-drawer" : ""}`}>
      <header className="rail">
        <span className="brand">Turnabout Auction</span>
        <button className="rail-btn" onClick={() => { navigator.clipboard?.writeText(invite); setCopied(true); setTimeout(() => setCopied(false), 1500); }} title="Copy the link to send to the other players">
          Game {view.id} · {copied ? "link copied" : "copy invite"}
        </button>
        {view.phase !== "lobby" && (
          <span className="turnmeter" aria-label={`Turn ${view.turn} of ${view.lastTurn}`}>
            {Array.from({ length: view.lastTurn }, (_, i) => <i key={i} className={i + 1 < view.turn ? "past" : i + 1 === view.turn ? "now" : ""} />)}
            <span>Turn {view.turn} of {view.lastTurn}</span>
          </span>
        )}
        {view.phase !== "lobby" && <span className="phase-name">{PHASE[view.phase].name}</span>}
        <span className="grow" />
        <select className="rail-select" value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label="Card language">
          <option value="en">English</option><option value="fr">Français</option>
        </select>
        <button className={`rail-btn ${drawer === "log" ? "on" : ""}`} onClick={() => setDrawer(drawer === "log" ? null : "log")}>Log and chat{unread > 0 && <b className="badge">{unread}</b>}</button>
        {view.phase !== "lobby" && view.phase !== "finished" && <button className={`rail-btn ${drawer === "tools" ? "on" : ""}`} onClick={() => setDrawer(drawer === "tools" ? null : "tools")}>Tools</button>}
        <span className={`lamp ${status === "online" ? "on" : ""}`} title={status === "online" ? "Connected" : "Reconnecting…"} />
      </header>
      {error && <div className="toast" role="alert">{error}</div>}

      <main className="felt">
        <div className="tooling">
          {view.phase === "lobby" ? <Lobby view={view} send={send} lang={lang} /> : <Board view={view} send={send} lang={lang} />}
        </div>
      </main>

      {drawer && (
        <aside className="drawer">
          {drawer === "log" ? <Log view={view} send={send} /> : <Tools view={view} send={send} lang={lang} />}
        </aside>
      )}
    </div>
  );
}

function useUnread(view: PlayerView, open: boolean) {
  const seen = useRef(view.log.length);
  if (open) seen.current = view.log.length;
  return open ? 0 : view.log.slice(seen.current).filter((e) => e.kind === "chat").length;
}

// ---------------- lobby ----------------

function Lobby({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const isHost = view.me === view.host;
  const n = view.players.length;
  const need = n + 1;
  const toggle = (era: string) => send({ type: "setEras", eras: view.eras.includes(era) ? view.eras.filter((e) => e !== era) : [...view.eras, era] });
  const host = view.players.find((p) => p.seat === view.host)?.name;
  return (
    <div className="lobby">
      <section>
        <h2>At the table</h2>
        <div className="lobby-seats">
          {view.players.map((p) => (
            <div key={p.seat} className="plaque">
              <span className={`lamp ${view.connected.includes(p.seat) ? "on" : ""}`} />
              <span className="plaque-name">{p.name}</span>
              {p.seat === view.me && <span className="plaque-note">you</span>}
            </div>
          ))}
        </div>
        <p className="quiet">Send the invite link (top left) to the others. You need at least 3 players.</p>
      </section>
      <section>
        <h2>Eras in the deck</h2>
        <p className="quiet">{view.eras.length} of {need} chosen: one more than there are players. The no-Era cards are always in.</p>
        <div className="eras">
          {view.allEras.map((e) => (
            <button key={e.era} className={`era ${view.eras.includes(e.era) ? "on" : ""}`} disabled={!isHost} onClick={() => toggle(e.era)} aria-pressed={view.eras.includes(e.era)}>
              <b>{eraName(e.era, lang)}</b>
              <span>{e.sets.join(", ")}</span>
            </button>
          ))}
        </div>
        {isHost
          ? <button className="brass big" disabled={n < 3 || view.eras.length !== need} onClick={() => send({ type: "start" })}>Start the game</button>
          : <p className="quiet">{host} chooses the Eras and starts the game.</p>}
      </section>
    </div>
  );
}

// ---------------- the board ----------------

const isReady = (view: PlayerView, p: PublicPlayer) =>
  ({ draw: p.placed, trade: p.doneTrading, sell: p.locked, results: p.confirmed } as Record<string, boolean>)[view.phase] ?? false;

function Board({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const others = view.players.filter((p) => p.seat !== view.me);
  const me = view.players.find((p) => p.seat === view.me)!;
  const top = view.discard.at(-1);
  // Selling is edited here and sent to the server as it changes
  const sale = useSaleDraft(view, send);

  return (
    <div className="board">
      <div className="seats-top" style={{ ["--n" as string]: others.length }}>
        {others.map((p) => <Seat key={p.seat} p={p} view={view} lang={lang} />)}
      </div>

      <div className="middle">
        <Pile count={view.deckCount} label="Deck" lang={lang} />
        <div className="block">
          <Center view={view} send={send} lang={lang} sale={sale} />
        </div>
        <Pile count={view.discard.length} label="Discard" lang={lang} top={top ? { id: top.card, uid: top.uid } : undefined} />
      </div>

      <MySeat view={view} me={me} send={send} lang={lang} sale={sale} />
    </div>
  );
}

function Plaque({ p, view, big }: { p: PublicPlayer; view: PlayerView; big?: boolean }) {
  const ready = view.phase !== "finished" && isReady(view, p);
  return (
    <div className={`plaque ${big ? "big" : ""} ${view.winners.includes(p.seat) ? "winner" : ""}`}>
      <span className={`lamp ${view.connected.includes(p.seat) ? "on" : ""}`} title={view.connected.includes(p.seat) ? "Online" : "Offline"} />
      <span className="plaque-name">{p.name}</span>
      <Coins gold={p.gold} />
      {view.phase !== "finished" && <span className={`ready-dot ${ready ? "on" : ""}`}>{ready ? "Ready" : "Waiting"}</span>}
    </div>
  );
}

function Seat({ p, view, lang }: { p: PublicPlayer; view: PlayerView; lang: Lang }) {
  return (
    <section className="seat">
      <Plaque p={p} view={view} />
      <div className="seat-cards">
        {p.reserveCount > 0 && (
          <div className="reserve-stack" title={`${p.reserveCount} hidden in reserve`}>
            {Array.from({ length: p.reserveCount }, (_, i) => <Back key={i} size="s" uid={`${p.seat}r${i}`} />)}
          </div>
        )}
        <div className="fan" style={{ ["--ov" as string]: overlap(p.display.length) }}>
          {p.display.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} size="s" />)}
        </div>
        {p.drawnCount > 0 && view.phase === "draw" && (
          <div className="reserve-stack drawn" title="Drawn this turn, not on the table yet">
            {Array.from({ length: p.drawnCount }, (_, i) => <Back key={i} size="s" uid={`${p.seat}d${i}`} />)}
          </div>
        )}
      </div>
    </section>
  );
}

/** Cards overlap more as a row fills up, like a hand of cards. */
const overlap = (n: number) => (n <= 4 ? -0.2 : n <= 6 ? -0.34 : n <= 9 ? -0.5 : -0.62);

// ---------------- my seat ----------------

function readyAction(view: PlayerView, hide: string[], problems: string[]): { label: string; on: boolean; disabled?: string; act: Action } | null {
  const m = view.mine;
  switch (view.phase) {
    case "draw": return { label: m.placed ? "Ready" : "Ready", on: m.placed, act: m.placed ? { type: "unplace" } : { type: "place", reserve: hide } };
    case "trade": return { label: "Ready", on: m.doneTrading, act: { type: "doneTrading", done: !m.doneTrading } };
    case "sell": return { label: "Ready", on: m.locked, disabled: !m.locked && problems.length ? problems[0] : undefined, act: { type: "lock", locked: !m.locked } };
    case "results": return { label: "Ready", on: m.confirmed, act: { type: "confirm", confirmed: !m.confirmed } };
    default: return null;
  }
}

function MySeat({ view, me, send, lang, sale }: { view: PlayerView; me: PublicPlayer; send: Send; lang: Lang; sale: SaleDraft }) {
  const m = view.mine;
  const selling = new Set(["sell", "results"].includes(view.phase) ? walkSale(sale.sale).map((w) => w.node.uid) : []);
  const canSell = view.phase === "sell" && !m.locked;
  const ready = readyAction(view, sale.hide, sale.problems);
  const hint = PHASE[view.phase].hint;

  const cardFor = (c: CardInst, hidden: boolean) => {
    const inSale = selling.has(c.uid);
    const reveal = view.phase === "trade" && hidden;
    return (
      <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} size="l" dim={inSale}
        tag={inSale ? "for sale" : undefined}
        onClick={canSell && !inSale ? () => sale.add(c) : undefined}
        className={hidden ? "hidden-card" : ""}>
        {reveal && <button className="on-card" onClick={(e) => { e.stopPropagation(); send({ type: "reveal", uid: c.uid }); }}>Reveal</button>}
      </Card>
    );
  };

  return (
    <section className="my-seat">
      <div className="my-side">
        <Plaque p={me} view={view} big />
        {ready && (
          <button className={`ready ${ready.on ? "on" : ""}`} disabled={!!ready.disabled} title={ready.disabled}
            onClick={() => send(ready.act)} aria-pressed={ready.on}>
            <span className="ready-lamp" />{ready.on ? "Ready" : "Ready?"}
          </button>
        )}
        {ready?.disabled && <p className="why">{ready.disabled}</p>}
        {!ready?.disabled && hint && <p className="hint">{ready?.on ? "Click again to change your mind." : hint}</p>}
      </div>
      <div className="my-cards">
        <div className="zone reserve">
          <span className="zone-label">Reserve, hidden from others · {m.reserve.length} of 4</span>
          <div className="row">{m.reserve.length ? m.reserve.map((c) => cardFor(c, true)) : <span className="zone-empty">Empty</span>}</div>
        </div>
        <div className="zone display">
          <span className="zone-label">On display</span>
          <div className="row" style={{ ["--ov" as string]: overlap(m.display.length) }}>{m.display.length ? m.display.map((c) => cardFor(c, false)) : <span className="zone-empty">Nothing on display</span>}</div>
        </div>
      </div>
    </section>
  );
}

// ---------------- the middle of the table, by phase ----------------

function Center({ view, send, lang, sale }: { view: PlayerView; send: Send; lang: Lang; sale: SaleDraft }) {
  switch (view.phase) {
    case "draw": return <DrawTray view={view} lang={lang} sale={sale} />;
    case "trade": return <div className="block-quiet"><p className="block-title">Trading</p><p>Deal by voice; hand things over with Tools.</p></div>;
    case "sell": return <SaleMat view={view} lang={lang} sale={sale} />;
    case "results": return <Results view={view} send={send} lang={lang} />;
    case "finished": return <Finished view={view} />;
    default: return null;
  }
}

function DrawTray({ view, lang, sale }: { view: PlayerView; lang: Lang; sale: SaleDraft }) {
  const m = view.mine;
  const free = 4 - m.reserve.length;
  if (!m.drawn.length) return <div className="block-quiet"><p className="block-title">Nothing to draw</p><p>You already hold 9 or more.</p></div>;
  return (
    <div className="tray">
      <p className="block-title">You drew {m.drawn.length}. Hide up to {free} in your reserve ({sale.hide.length} chosen).</p>
      <div className="row center">
        {m.drawn.map((c) => {
          const hidden = sale.hide.includes(c.uid);
          return (
            <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} size="m" selected={hidden} tag={hidden ? "to reserve" : "to display"}
              onClick={m.placed ? undefined : () => sale.toggleHide(c.uid, free)} />
          );
        })}
      </div>
    </div>
  );
}

// ---- selling ----

interface SaleDraft {
  sale: SaleNode[];
  facts: SaleFacts;
  problems: string[];
  hide: string[];
  add: (c: CardInst) => void;
  update: (uid: string, f: (n: SaleNode) => SaleNode | null) => void;
  setFacts: (f: SaleFacts) => void;
  toggleHide: (uid: string, max: number) => void;
}

function mapSale(nodes: SaleNode[], f: (n: SaleNode) => SaleNode | null): SaleNode[] {
  return nodes.flatMap((n) => {
    const m = f(n);
    return m ? [{ ...m, attached: mapSale(m.attached ?? [], f), stored: mapSale(m.stored ?? [], f) }] : [];
  });
}

function useSaleDraft(view: PlayerView, send: Send): SaleDraft {
  const m = view.mine;
  const [sale, setSale] = useState<SaleNode[]>(m.sale);
  const [facts, setFacts] = useState<SaleFacts>(m.facts);
  const [hide, setHide] = useState<string[]>(m.pendingReserve ?? []);
  const key = `${view.turn}:${view.phase}`;
  const last = useRef(key);
  // A new phase or turn starts from what the server has
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    setSale(m.sale);
    setFacts(m.facts);
    setHide(m.pendingReserve ?? []);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const push = (s: SaleNode[], f: SaleFacts) => { if (view.phase === "sell" && !m.locked) send({ type: "setSale", sale: s, facts: f }); };
  return {
    sale, facts, hide,
    problems: saleProblems(sale, catalog),
    add: (c) => setSale((s) => { const n = [...s, { uid: c.uid, card: c.card }]; push(n, facts); return n; }),
    update: (uid, f) => setSale((s) => { const n = mapSale(s, (x) => (x.uid === uid ? f(x) : x)); push(n, facts); return n; }),
    setFacts: (f) => { setFacts(f); push(sale, f); },
    toggleHide: (uid, max) => setHide((h) => (h.includes(uid) ? h.filter((u) => u !== uid) : h.length < max ? [...h, uid] : h)),
  };
}

function SaleMat({ view, lang, sale }: { view: PlayerView; lang: Lang; sale: SaleDraft }) {
  const m = view.mine;
  const locked = m.locked;
  const others = view.players.filter((p) => p.seat !== view.me);
  const [menu, setMenu] = useState<string | null>(null);
  const hand: CardInst[] = [...m.reserve, ...m.display];
  const used = new Set(walkSale(sale.sale).map((w) => w.node.uid));
  const free = hand.filter((c) => !used.has(c.uid));
  const groups = new Set(sale.sale.map((n) => effectiveCard(n, sale.sale, catalog).set));

  const Lot = ({ node, depth = 0 }: { node: SaleNode; depth?: number }) => {
    const card = effectiveCard(node, sale.sale, catalog);
    const printed = catalog.get(node.card)!;
    const room = containerSize(card) - (node.stored?.length ?? 0);
    const attachable = free.filter((c) => canAttachTo(catalog.get(c.card)!, card));
    const isForgery = printed.id === "convincing_forgery";
    const open = menu === node.uid;
    const copyTargets = walkSale(sale.sale).filter((w) => w.node.uid !== node.uid && w.node.card !== "convincing_forgery");
    const pick = (label: string, list: CardInst[], f: (c: CardInst) => void) =>
      list.length > 0 && (
        <div className="menu-group">
          <span>{label}</span>
          {list.map((c) => <button key={c.uid} onClick={() => { f(c); setMenu(null); }}>{nameOf(c.card, lang)}</button>)}
        </div>
      );
    return (
      <div className={`lot ${depth ? "nested" : ""}`}>
        <div className="lot-main">
          <Card id={card.id} uid={node.uid} lang={lang} size="m" tag={isForgery ? (node.copies ? `Forgery: ${nameOf(card.id, lang)}` : "Forgery: copies?") : undefined}
            onClick={locked ? undefined : () => setMenu(open ? null : node.uid)} />
          {open && !locked && (
            <div className="menu" onMouseLeave={() => setMenu(null)}>
              {isForgery && copyTargets.length > 0 && (
                <div className="menu-group">
                  <span>Copies</span>
                  {copyTargets.map((w) => <button key={w.node.uid} onClick={() => { sale.update(node.uid, (n) => ({ ...n, copies: w.node.uid })); setMenu(null); }}>{nameOf(w.node.card, lang)}</button>)}
                </div>
              )}
              {room > 0 && pick(`Store inside (${room} free)`, free, (c) => sale.update(node.uid, (n) => ({ ...n, stored: [...(n.stored ?? []), { uid: c.uid, card: c.card }] })))}
              {pick("Attach", attachable, (c) => sale.update(node.uid, (n) => ({ ...n, attached: [...(n.attached ?? []), { uid: c.uid, card: c.card }] })))}
              <button className="take-back" onClick={() => { sale.update(node.uid, () => null); setMenu(null); }}>Take back to hand</button>
            </div>
          )}
        </div>
        {(node.attached?.length ?? 0) > 0 && <div className="tucked attached"><span>attached</span>{node.attached!.map((n) => <Lot key={n.uid} node={n} depth={depth + 1} />)}</div>}
        {(node.stored?.length ?? 0) > 0 && <div className="tucked stored"><span>inside</span>{node.stored!.map((n) => <Lot key={n.uid} node={n} depth={depth + 1} />)}</div>}
      </div>
    );
  };

  return (
    <div className="mat">
      <p className="block-title">
        Your sale{groups.size > 0 && <span className="quiet"> · {[...groups].join(" and ")}</span>}
        {locked && <span className="quiet"> · locked in</span>}
      </p>
      {sale.sale.length === 0
        ? <p className="quiet">Click cards in your hand below to put them up for sale. Selling nothing is allowed.</p>
        : <div className="lots">{sale.sale.map((n) => <Lot key={n.uid} node={n} />)}</div>}
      {!locked && sale.sale.length > 0 && <p className="quiet small">Click a card in your sale to store or attach cards, choose what a Forgery copies, or take it back.</p>}
      <div className="facts">
        <label><input type="checkbox" disabled={locked} checked={sale.facts.firstTrade} onChange={(e) => sale.setFacts({ ...sale.facts, firstTrade: e.target.checked })} /> I was in the first trade</label>
        <label>Trades I made <input type="number" min={0} disabled={locked} value={sale.facts.trades} onChange={(e) => sale.setFacts({ ...sale.facts, trades: Number(e.target.value) || 0 })} /></label>
        <span>Traded with
          {others.map((o) => (
            <label key={o.seat}><input type="checkbox" disabled={locked} checked={sale.facts.tradedWith.includes(o.seat)}
              onChange={(e) => sale.setFacts({ ...sale.facts, tradedWith: e.target.checked ? [...sale.facts.tradedWith, o.seat] : sale.facts.tradedWith.filter((s) => s !== o.seat) })} /> {o.name}</label>
          ))}
        </span>
      </div>
    </div>
  );
}

// ---- results ----

function Results({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const res = view.results;
  if (!res || !view.sales) return <p className="block-title">Working out the sales…</p>;
  return (
    <div className="results">
      {res.players.map((pr) => (
        <SaleRow key={pr.id} pr={pr} sale={view.sales![pr.id] ?? []} name={view.players.find((p) => p.seat === pr.id)?.name ?? pr.id} lang={lang} me={pr.id === view.me}>
          {pr.id === view.me && <MyChoices view={view} send={send} lang={lang} />}
        </SaleRow>
      ))}
    </div>
  );
}

function SaleRow({ pr, sale, name, lang, me, children }: { pr: PlayerResult; sale: SaleNode[]; name: string; lang: Lang; me: boolean; children?: ReactNode }) {
  const nodes = walkSale(sale).map((w) => w.node);
  return (
    <div className={`sale-row ${me ? "me" : ""}`}>
      <div className="sale-who">
        <span className="plaque-name">{name}</span>
        <span className="sale-total">+{pr.total}</span>
        {pr.gold.map((g, i) => <span key={i} className="quiet small">{g.source}: {g.amount >= 0 ? "+" : ""}{g.amount}</span>)}
        {pr.cappedFrom && <span className="quiet small">Serpent's Eye cap: {pr.cappedFrom} → {pr.saleTotal}</span>}
      </div>
      <div className="row">
        {nodes.length === 0 && <span className="quiet">Sold nothing.</span>}
        {nodes.map((n) => {
          const units = pr.units.filter((u) => u.uid === n.uid || u.uid.startsWith(`${n.uid}#`));
          const value = units.reduce((s, u) => s + u.value, 0);
          const destroyed = pr.destroyed.find((d) => d.uid === n.uid && d.from === "sale");
          const id = effectiveCard(n, sale, catalog).id;
          return (
            <Card key={n.uid} id={id} uid={n.uid} lang={lang} size="m" value={destroyed ? undefined : value}
              tag={destroyed ? `destroyed (${destroyed.by})` : n.card !== id ? "Forgery" : undefined}
              lines={units.map((u) => `${u.name}: ${u.line}`)} />
          );
        })}
      </div>
      {(pr.destroyed.some((d) => d.from === "hand") || pr.nextTurn.length > 0) && (
        <div className="quiet small">
          {pr.destroyed.filter((d) => d.from === "hand").map((d) => <div key={d.uid}>Destroyed from hand: {d.name} ({d.by})</div>)}
          {pr.nextTurn.map((t, i) => <div key={i}>Next turn: {t.effect}</div>)}
        </div>
      )}
      {children}
    </div>
  );
}

function MyChoices({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const me = view.mine;
  const [choices, setChoices] = useState<Record<string, unknown>>(me.choices);
  const [manual, setManual] = useState<Record<string, ManualEntry>>(me.manual);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    send({ type: "setChoices", choices, manual });
  }, [choices, manual]); // eslint-disable-line react-hooks/exhaustive-deps

  const mySale = view.sales?.[view.me] ?? [];
  const items = walkSale(mySale).map((w) => w.node);
  const kept = [...me.reserve, ...me.display].filter((c) => !items.some((n) => n.uid === c.uid));
  const sets = [...new Set(items.map((n) => effectiveCard(n, mySale, catalog).set))];
  const others = view.players.filter((p) => p.seat !== view.me);
  const altars = view.players.flatMap((p) => walkSale(view.sales?.[p.seat] ?? []).filter((w) => effectiveCard(w.node, view.sales![p.seat], catalog).id === "altar_of_ra").map((w) => ({ owner: p.name, uid: w.node.uid })));
  const myRes = view.results?.players.find((p) => p.id === view.me);
  const withChoice = items.filter((n) => HAS_CHOICE.has(effectiveCard(n, mySale, catalog).id));
  const locked = me.confirmed;
  if (!withChoice.length && !(altars.length && items.length) && !myRes?.manual.length) return null;

  return (
    <fieldset className="choices" disabled={locked}>
      {withChoice.map((n) => {
        const card = effectiveCard(n, mySale, catalog);
        return (
          <div key={n.uid} className="choice"><b>{nameOf(card.id, lang)}</b>
            <ChoiceControls cardId={card.id} uid={n.uid} choice={choices[n.uid]} setChoice={(v) => setChoices((c) => ({ ...c, [n.uid]: v }))}
              items={items.map((x) => ({ uid: x.uid, label: nameOf(effectiveCard(x, mySale, catalog).id, lang), set: effectiveCard(x, mySale, catalog).set }))}
              kept={kept.map((k) => ({ uid: k.uid, label: nameOf(k.card, lang) }))} sets={sets} others={others.map((o) => ({ uid: o.seat, label: o.name }))} />
          </div>
        );
      })}
      {items.length > 0 && altars.map((a) => (
        <div key={a.uid} className="choice"><b>Altar of Ra ({a.owner})</b>
          <select value={(choices[`altar:${a.uid}`] as string) ?? ""} onChange={(e) => setChoices((c) => ({ ...c, [`altar:${a.uid}`]: e.target.value || undefined }))}>
            <option value="">destroy my lowest base value</option>
            {items.map((x) => <option key={x.uid} value={x.uid}>destroy {nameOf(effectiveCard(x, mySale, catalog).id, lang)}</option>)}
          </select>
        </div>
      ))}
      {myRes?.manual.map((mm) => (
        <div key={mm.uid} className="choice"><b>{mm.card}</b> <span className="quiet">{mm.status === "outdated" ? "changed since the app was updated" : "not automated"}: enter its effect</span>
          {(["flat", "mult", "gold"] as const).map((k) => (
            <label key={k}>{k === "flat" ? "+ sell value" : k === "mult" ? "× multiplier" : "+ gold"}
              <input type="number" value={manual[mm.uid]?.[k] ?? ""} onChange={(e) => setManual((x) => ({ ...x, [mm.uid]: { ...x[mm.uid], [k]: Number(e.target.value) || undefined } }))} />
            </label>
          ))}
        </div>
      ))}
    </fieldset>
  );
}

function Finished({ view }: { view: PlayerView }) {
  const ranked = [...view.players].sort((a, b) => b.gold - a.gold);
  const names = view.winners.map((s) => view.players.find((p) => p.seat === s)?.name);
  return (
    <div className="finale">
      <p className="finale-title">{names.join(" and ")} {names.length > 1 ? "share the win" : "wins"}</p>
      <table className="ledger">
        <thead><tr><th>Dealer</th>{view.turns.map((t) => <th key={t.turn}>Turn {t.turn}</th>)}<th>Gold</th></tr></thead>
        <tbody>
          {ranked.map((p) => (
            <tr key={p.seat} className={view.winners.includes(p.seat) ? "win" : ""}>
              <td>{p.name}</td>
              {view.turns.map((t) => <td key={t.turn}>+{t.sales[p.seat]?.total ?? 0}</td>)}
              <td><b>{p.gold}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------- drawer: log, chat, tools ----------------

function Log({ view, send }: { view: PlayerView; send: Send }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [view.log.length]);
  return (
    <section className="log">
      <h3>Log and chat</h3>
      <div className="log-list">
        {view.log.slice(-250).map((e) => (
          <div key={e.n} className={`entry ${e.kind}`}>{e.kind !== "chat" && <span className="t">T{e.turn}</span>}{e.text}</div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ type: "chat", text }); setText(""); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message the table" aria-label="Chat message" />
      </form>
    </section>
  );
}

type ToolKind = "gold" | "giveGold" | "giveUp" | "giveDown" | "toDisplay" | "toReserve" | "destroy" | "drawReserve" | "drawDisplay" | "fromDiscard";
const TOOLS: { k: ToolKind; label: string }[] = [
  { k: "giveUp", label: "Give a card, face up" },
  { k: "giveDown", label: "Give a card, face down" },
  { k: "giveGold", label: "Give gold to a player" },
  { k: "gold", label: "Take gold from the bank, or pay it" },
  { k: "destroy", label: "Destroy a card from my hand" },
  { k: "drawReserve", label: "Draw an extra card into my reserve" },
  { k: "drawDisplay", label: "Draw an extra card onto my display" },
  { k: "toDisplay", label: "Move a card to my display" },
  { k: "toReserve", label: "Move a card to my reserve" },
  { k: "fromDiscard", label: "Take a card from the discard pile" },
];

function Tools({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const [k, setK] = useState<ToolKind>("giveUp");
  const [uid, setUid] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState("");
  const me = view.mine;
  const hand = [...me.reserve, ...me.display];
  const others = view.players.filter((p) => p.seat !== view.me);
  const needsCard = ["giveUp", "giveDown", "toDisplay", "toReserve", "destroy"].includes(k);
  const needsPlayer = ["giveUp", "giveDown", "giveGold"].includes(k);
  const needsAmount = ["gold", "giveGold"].includes(k);
  const cardsFor = k === "toDisplay" ? me.reserve : k === "toReserve" ? me.display : hand;

  const tool = useMemo<ManualTool>(() => {
    switch (k) {
      case "gold": return { kind: "gold", amount };
      case "giveGold": return { kind: "giveGold", to, amount };
      case "giveUp": return { kind: "giveCard", uid, to, faceDown: false };
      case "giveDown": return { kind: "giveCard", uid, to, faceDown: true };
      case "toDisplay": return { kind: "moveCard", uid, to: "display" };
      case "toReserve": return { kind: "moveCard", uid, to: "reserve" };
      case "destroy": return { kind: "destroy", uid };
      case "drawReserve": return { kind: "drawExtra", to: "reserve" };
      case "drawDisplay": return { kind: "drawExtra", to: "display" };
      case "fromDiscard": return { kind: "takeFromDiscard", uid, to: "display" };
    }
  }, [k, uid, to, amount]);

  return (
    <section className="tools">
      <h3>Tools</h3>
      <p className="quiet small">For trades, and for card effects the app doesn't handle yet. Each use goes in the log with your reason.</p>
      <select value={k} onChange={(e) => { setK(e.target.value as ToolKind); setUid(""); }} aria-label="Tool">
        {TOOLS.map((t) => <option key={t.k} value={t.k}>{t.label}</option>)}
      </select>
      {needsCard && (
        <select value={uid} onChange={(e) => setUid(e.target.value)} aria-label="Card">
          <option value="">Which card?</option>
          {cardsFor.map((c) => <option key={c.uid} value={c.uid}>{nameOf(c.card, lang)}{me.reserve.includes(c) ? " (reserve)" : ""}</option>)}
        </select>
      )}
      {k === "fromDiscard" && (
        <select value={uid} onChange={(e) => setUid(e.target.value)} aria-label="Card">
          <option value="">Which card?</option>
          {[...view.discard].reverse().map((c) => <option key={c.uid} value={c.uid}>{nameOf(c.card, lang)}</option>)}
        </select>
      )}
      {needsPlayer && (
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Player">
          <option value="">To whom?</option>
          {others.map((p) => <option key={p.seat} value={p.seat}>{p.name}</option>)}
        </select>
      )}
      {needsAmount && <label className="stack">{k === "gold" ? "Gold (negative pays the bank)" : "Gold"}<input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} /></label>}
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? e.g. trade with Ry" aria-label="Reason" />
      <button className="brass" disabled={!reason.trim() || (needsCard && !uid) || (needsPlayer && !to) || (k === "fromDiscard" && !uid)}
        onClick={() => { send({ type: "manual", tool, reason }); setReason(""); setUid(""); }}>
        {TOOLS.find((t) => t.k === k)!.label}
      </button>
    </section>
  );
}
