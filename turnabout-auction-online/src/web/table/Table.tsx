// The table, in the Velvet Night look (design canvas AK). Everything is laid out on a stage 900
// units tall that is scaled to the window; its width follows the window's shape (at least 1280),
// so the table always fills the screen: the others' cabinets on the wall, your vitrine and your
// reserve (as a hand) at the marble table, Ready at the bottom right.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { SaleNode } from "../../engine/types.js";
import { effectiveCard, saleProblems, walkSale } from "../../game/validate.js";
import type { Action, CardInst, PlayerView, PublicPlayer } from "../../game/types.js";
import { catalog, eraName, type Lang } from "../shared.js";
import { inLang, setLabel } from "../../i18n.js";
import { LangSwitch, useT, type T } from "../i18n.js";
import { play, useGameSounds, useSoundOn } from "./sound.js";
import { Back, Card, Carousel, ZoomProvider } from "./cards.js";
import { Log, Tools } from "./drawer.js";
import type { Status } from "./net.js";
import { DiscardBrowser, Inspect, Ledger, OfferDialog, SaleDetails, TradeBuilder, Winner, type TradeDraft } from "./overlays.js";
import { Backstage, Center } from "./panels.js";

export type Send = (a: Action) => void;
/** The layout is designed 900 units tall; the stage is never narrower than MIN_W. */
export const STAGE_H = 900, MIN_W = 1280;
const StageSize = createContext({ W: 1440, H: STAGE_H });
/** The stage's size in layout units (W ≥ 1280, H ≥ 900). */
export const useStage = () => useContext(StageSize);

export function Table(props: { view: PlayerView; send: Send; status: Status; error: string | null; lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <Stage>
      <ZoomProvider><TableInner {...props} /></ZoomProvider>
    </Stage>
  );
}

/** Scales the table to the window and stretches the stage to the window's shape: no bars. */
export function Stage({ children }: { children: ReactNode }) {
  const measure = () => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const scale = Math.min(vh / STAGE_H, vw / MIN_W);
    return { scale, W: vw / scale, H: vh / scale };
  };
  const [dims, setDims] = useState(measure);
  useLayoutEffect(() => {
    const fit = () => setDims(measure());
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  return (
    <div className="viewport">
      <div className="stage" style={{ width: dims.W, height: dims.H, transform: `scale(${dims.scale})` }}>
        <StageSize.Provider value={{ W: dims.W, H: dims.H }}>{children}</StageSize.Provider>
      </div>
    </div>
  );
}

// ---------------- what's open on top of the table ----------------

export type Overlay =
  | { kind: "inspect"; seat: string }
  | { kind: "trade"; draft: TradeDraft }
  | { kind: "offer"; id: string }
  | { kind: "details"; seat: string }
  | { kind: "discard" }
  | { kind: "ledger" }
  | null;

function TableInner({ view, send, status, error, lang, setLang }: { view: PlayerView; send: Send; status: Status; error: string | null; lang: Lang; setLang: (l: Lang) => void }) {
  const { t } = useT();
  const [drawer, setDrawer] = useState<"log" | "tools" | null>(null);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [copied, setCopied] = useState(false);
  const [winnerOpen, setWinnerOpen] = useState(true);
  const invite = `${location.origin}${location.pathname}#/g/${view.id}`;
  const unread = useUnread(view, drawer === "log");
  const copyInvite = () => { navigator.clipboard?.writeText(invite); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  useGameSounds(view);
  useEffect(() => { if (error) play("error"); }, [error]);
  // Close dialogs that no longer make sense
  useEffect(() => {
    if (overlay?.kind === "trade" || overlay?.kind === "offer") { if (view.phase !== "trade") setOverlay(null); }
    if (overlay?.kind === "offer" && !view.offers.some((o) => o.id === overlay.id && o.status === "open")) setOverlay(null);
  }, [view, overlay]);

  return (
    <div className="room">
      {view.phase === "lobby"
        ? <Lobby view={view} send={send} lang={lang} invite={invite} copied={copied} copyInvite={copyInvite} />
        : <Board view={view} send={send} lang={lang} overlay={overlay} setOverlay={setOverlay}
            openDrawer={(d) => setDrawer(drawer === d ? null : d)} unread={unread} copyInvite={copyInvite} copied={copied} setLang={setLang} status={status} />}
      {error && <div className="toast" role="alert">{error}</div>}
      {drawer && (
        <aside className="drawer">
          <button className="drawer-close" onClick={() => setDrawer(null)} aria-label={t("Close", "Fermer")}>×</button>
          {drawer === "log" ? <Log view={view} send={send} /> : <Tools view={view} send={send} lang={lang} />}
        </aside>
      )}
      {overlay && <Overlays view={view} send={send} lang={lang} overlay={overlay} setOverlay={setOverlay} />}
      {view.phase === "finished" && winnerOpen && !overlay && <Winner view={view} send={send} close={() => setWinnerOpen(false)} openLedger={() => setOverlay({ kind: "ledger" })} />}
    </div>
  );
}

function Overlays({ view, send, lang, overlay, setOverlay }: { view: PlayerView; send: Send; lang: Lang; overlay: NonNullable<Overlay>; setOverlay: (o: Overlay) => void }) {
  const close = () => setOverlay(null);
  switch (overlay.kind) {
    case "inspect": return <Inspect view={view} seat={overlay.seat} lang={lang} close={close} propose={(d) => setOverlay({ kind: "trade", draft: d })} />;
    case "trade": return <TradeBuilder view={view} send={send} lang={lang} draft={overlay.draft} close={close} />;
    case "offer": return <OfferDialog view={view} send={send} lang={lang} id={overlay.id} close={close} counter={(d) => setOverlay({ kind: "trade", draft: d })} />;
    case "details": return <SaleDetails view={view} send={send} lang={lang} seat={overlay.seat} close={close} />;
    case "discard": return <DiscardBrowser view={view} lang={lang} close={close} />;
    case "ledger": return <Ledger view={view} close={close} />;
  }
}

function useUnread(view: PlayerView, open: boolean) {
  const seen = useRef(view.log.length);
  if (open) seen.current = view.log.length;
  return open ? 0 : view.log.slice(seen.current).filter((e) => e.kind === "chat").length;
}

// ---------------- the lobby ----------------

function Lobby({ view, send, lang, invite, copied, copyInvite }: { view: PlayerView; send: Send; lang: Lang; invite: string; copied: boolean; copyInvite: () => void }) {
  const { t } = useT();
  const isHost = view.me === view.host;
  const watching = view.spectating;
  const n = view.players.length;
  const need = n + 1;
  const toggle = (era: string) => send({ type: "setEras", eras: view.eras.includes(era) ? view.eras.filter((e) => e !== era) : [...view.eras, era] });
  const host = view.players.find((p) => p.seat === view.host)?.name;
  const maxPlayers = Math.max(3, view.allEras.length - 1);
  return (
    <div className="lobby-room">
      <div className="lobby">
        <div className="corner"><SoundSwitch /><LangSwitch /></div>
        <h1>Turnabout Auction</h1>
        <p className="lede">{t("Game", "Partie")} {view.id}</p>
        <section>
          <h2>{t("At the table", "À la table")}</h2>
          <div className="lobby-seats">
            {[...view.players, ...view.spectators.map((x) => ({ ...x, watching: true }))].map((p) => (
              <div key={p.seat} className={`lobby-seat ${"watching" in p ? "watching" : ""}`}>
                <span className={`portrait ${view.connected.includes(p.seat) ? "on" : ""}`}>{p.name[0]}</span>
                <span>{p.name}{p.seat === view.me && <i> {t("(you)", "(vous)")}</i>}{p.seat === view.host && <i> · {t("host", "hôte")}</i>}{"watching" in p && <i> · {t("watching", "spectateur")}</i>}</span>
              </div>
            ))}
          </div>
          <div className="invite">
            <input readOnly value={invite} onFocus={(e) => e.target.select()} aria-label={t("Invite link", "Lien d'invitation")} />
            <button className="btn" onClick={copyInvite}>{copied ? t("Copied", "Copié") : t("Copy invite link", "Copier le lien d'invitation")}</button>
          </div>
          {isHost && (
            <div className="seat-mode" role="group" aria-label={t("How you take part", "Votre rôle")}>
              <span>{t("You:", "Vous :")}</span>
              <button className={`btn small ${!watching ? "primary" : ""}`} aria-pressed={!watching} onClick={() => send({ type: "spectate", on: false })}>{t("Play", "Jouer")}</button>
              <button className={`btn small ${watching ? "primary" : ""}`} aria-pressed={watching} onClick={() => send({ type: "spectate", on: true })}>{t("Watch (spectator)", "Regarder (spectateur)")}</button>
              <span className="quiet small">{watching ? t("You don't play. You see every player's hidden cards, offers and sales as they happen.", "Vous ne jouez pas. Vous voyez les cartes cachées, les offres et les ventes de tous les joueurs en direct.") : t("Or watch instead: you won't play, and you'll see everyone's hidden cards.", "Ou regardez : vous ne jouerez pas, et vous verrez les cartes cachées de tous.")}</span>
            </div>
          )}
          <p className="quiet">{t(`3 to ${maxPlayers} players with the Eras available now (you need one more Era than players).`, `De 3 à ${maxPlayers} joueurs avec les époques disponibles (il faut une époque de plus que de joueurs).`)}</p>
        </section>
        <section>
          <h2>{t(`Eras in the deck · ${view.eras.length} of ${need}`, `Époques dans la pioche · ${view.eras.length} sur ${need}`)}</h2>
          <div className="eras">
            {view.allEras.map((e) => (
              <button key={e.era} className={`era ${view.eras.includes(e.era) ? "on" : ""}`} disabled={!isHost} onClick={() => toggle(e.era)} aria-pressed={view.eras.includes(e.era)}>
                <b>{eraName(e.era, lang)}</b><span>{e.sets.map((x) => setLabel(x, lang)).join(" · ")}</span>
              </button>
            ))}
          </div>
          <p className="quiet small">{t("The no-Era cards are always in the deck.", "Les cartes sans époque sont toujours dans la pioche.")}</p>
          {isHost
            ? <button className="btn primary big" disabled={n < 3 || view.eras.length !== need} onClick={() => send({ type: "start" })}>
                {n < 3 ? t(`Waiting for ${3 - n} more player${3 - n > 1 ? "s" : ""}`, `En attente de ${3 - n} joueur${3 - n > 1 ? "s" : ""} de plus`) : view.eras.length !== need ? t(`Choose ${need} Eras`, `Choisissez ${need} époques`) : t("Start the game", "Lancer la partie")}
              </button>
            : <p className="quiet">{t(`${host} chooses the Eras and starts the game.`, `${host} choisit les époques et lance la partie.`)}</p>}
        </section>
        <div className="lobby-foot">
          <span />
          <a href="#/">{t("Leave", "Quitter")}</a>
        </div>
      </div>
    </div>
  );
}

// ---------------- the board ----------------

export interface SaleDraft {
  sale: SaleNode[];
  problems: string[];
  hide: string[];
  selected: Set<string>;
  add: (c: CardInst) => void;
  remove: (uid: string) => void;
  update: (uid: string, f: (n: SaleNode) => SaleNode | null) => void;
  toggleHide: (uid: string, max: number) => void;
  setHide: (h: string[]) => void;
}

function mapSale(nodes: SaleNode[], f: (n: SaleNode) => SaleNode | null): SaleNode[] {
  return nodes.flatMap((n) => {
    const m = f(n);
    return m ? [{ ...m, attached: mapSale(m.attached ?? [], f), stored: mapSale(m.stored ?? [], f) }] : [];
  });
}

function useSaleDraft(view: PlayerView, send: Send): SaleDraft {
  const { lang } = useT();
  const m = view.mine;
  const [sale, setSale] = useState<SaleNode[]>(m.sale);
  const [hide, setHide] = useState<string[]>(m.pendingReserve ?? []);
  const key = `${view.turn}:${view.phase}`;
  const last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    setSale(m.sale);
    setHide(m.pendingReserve ?? []);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const push = (s: SaleNode[]) => { if (view.phase === "sell" && !m.locked) send({ type: "setSale", sale: s }); };
  const change = (f: (s: SaleNode[]) => SaleNode[]) => setSale((s) => { const n = f(s); push(n); return n; });
  return {
    sale, hide,
    problems: inLang(lang, () => saleProblems(sale, catalog)),
    selected: new Set(walkSale(sale).map((w) => w.node.uid)),
    add: (c) => change((s) => (walkSale(s).some((w) => w.node.uid === c.uid) ? s : [...s, { uid: c.uid, card: c.card }])),
    remove: (uid) => change((s) => mapSale(s, (x) => (x.uid === uid ? null : x))),
    update: (uid, f) => change((s) => mapSale(s, (x) => (x.uid === uid ? f(x) : x))),
    toggleHide: (uid, max) => setHide((h) => (h.includes(uid) ? h.filter((u) => u !== uid) : h.length < max ? [...h, uid] : h)),
    setHide,
  };
}

/** What the table says each player is doing. */
export function statusOf(view: PlayerView, p: PublicPlayer, t: T): { text: string; ready: boolean } {
  switch (view.phase) {
    case "draw": return p.pending ? { text: t("Answering a card", "Répond à une carte"), ready: false } : p.placed ? { text: t("Ready", "Prêt"), ready: true } : { text: p.drawnCount ? t(`Placing ${p.drawnCount} new card${p.drawnCount > 1 ? "s" : ""}`, `Place ${p.drawnCount} nouvelle${p.drawnCount > 1 ? "s" : ""} carte${p.drawnCount > 1 ? "s" : ""}`) : t("Choosing", "Choisit"), ready: false };
    case "trade": return p.pending ? { text: t("Answering a card", "Répond à une carte"), ready: false } : p.doneTrading ? { text: t("Done trading", "A fini d'échanger"), ready: true } : { text: t("Trading", "Échange"), ready: false };
    case "sell": return p.locked ? { text: t("Sale confirmed", "Vente confirmée"), ready: true } : { text: t("Choosing a sale", "Prépare sa vente"), ready: false };
    case "actions": {
      const open = (view.results?.players.find((x) => x.id === p.seat)?.actions ?? []).filter((x) => !x.done && x.priority === view.actionLevel).length;
      return open ? { text: t(`Acting (Priority +${view.actionLevel})`, `Agit (Priorité +${view.actionLevel})`), ready: false } : { text: t("Done", "A fini"), ready: true };
    }
    case "results": return p.confirmed ? { text: t("Ready for next turn", "Prêt pour le tour suivant"), ready: true } : { text: t("Checking the results", "Consulte les résultats"), ready: false };
    case "finished": return { text: view.winners.includes(p.seat) ? t("Winner", "Gagnant") : t("Final", "Terminé"), ready: view.winners.includes(p.seat) };
    default: return { text: "", ready: false };
  }
}

/** Every card a player is selling, with its value once the sales are revealed. */
/** The sale results with explanations in the page language. */
export const resultsIn = (view: PlayerView, lang: Lang) => (lang === "fr" ? view.resultsFr ?? view.results : view.results);

export function soldBy(view: PlayerView, seat: string, lang: Lang = "en") {
  const sale = view.sales?.[seat] ?? [];
  const pr = resultsIn(view, lang)?.players.find((p) => p.id === seat);
  return walkSale(sale).map(({ node }) => {
    const units = pr?.units.filter((u) => u.uid === node.uid || u.uid.startsWith(`${node.uid}#`)) ?? [];
    const destroyed = pr?.destroyed.find((d) => d.uid === node.uid && d.from === "sale");
    return { uid: node.uid, card: effectiveCard(node, sale, catalog).id, value: destroyed ? 0 : units.reduce((s, u) => s + u.value, 0), destroyed: !!destroyed, lines: units.map((u) => `${u.name}${lang === "fr" ? " : " : ": "}${u.line}`) };
  });
}

/** Chunks a display into shelves of `cols` cards, at least `rows` shelves (past that the cabinet scrolls). */
function shelve<T>(cards: T[], cols: number, rows: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < Math.max(rows, Math.ceil(cards.length / cols)); i++) out.push(cards.slice(i * cols, (i + 1) * cols));
  return out;
}


function Board({ view, send, lang, overlay, setOverlay, openDrawer, unread, copyInvite, copied, setLang, status }: {
  view: PlayerView; send: Send; lang: Lang; overlay: Overlay; setOverlay: (o: Overlay) => void; openDrawer: (d: "log" | "tools") => void; unread: number;
  copyInvite: () => void; copied: boolean; setLang: (l: Lang) => void; status: Status;
}) {
  const sale = useSaleDraft(view, send);
  const { t, n: fmt } = useT();
  const { W, H } = useStage();
  const cx = W / 2;
  const watching = view.spectating;
  const others = view.players.filter((p) => p.seat !== view.me);
  const me: PublicPlayer = view.players.find((p) => p.seat === view.me) ?? {
    seat: view.me, name: nameOf(view, view.me), gold: 0, display: [], reserveCount: 0, drawnCount: 0,
    placed: true, doneTrading: true, locked: true, confirmed: true, pending: 0, stats: { trades: 0, bestSale: 0, bestSaleTurn: 0 },
  };
  const m = view.mine;
  const N = Math.max(1, others.length);
  const showSales = (view.phase === "results" || view.phase === "actions") && !!view.sales;
  // during Step 2 the sales are flipped, but their values aren't known until every priority action is done
  const valued = view.phase === "results";
  // in Step 2, an artefact an Eye of Ra (Priority +3) took, once every Eye is answered
  const eyeTook = (s: { destroyed: boolean }) => !valued && s.destroyed && (view.actionLevel ?? 3) < 3;

  // cabinet geometry: same card size in every cabinet, three shelves of five at full size
  const gap = 14;
  const cabW = Math.min(620, Math.floor((W - 40 - gap * (N - 1)) / N));
  const x0 = Math.round((W - (cabW * N + gap * (N - 1))) / 2);
  const innerW = cabW - 28, shelfH = 222;
  let best = { cols: 5, cw: 30 };
  for (let cols = 4; cols <= 10; cols++) {
    const rows = Math.ceil(15 / cols);
    const cw = Math.min(Math.floor((innerW - (cols - 1) * 6) / cols), Math.floor((shelfH / rows - 10) / 1.23));
    if (cw > best.cw) best = { cols, cw };
  }
  const nRows = Math.ceil(15 / best.cols);
  const cabCenter = (seat: string) => {
    const j = others.findIndex((p) => p.seat === seat);
    return j < 0 ? { x: cx, y: 600 } : { x: x0 + j * (cabW + gap) + cabW / 2, y: 318 };
  };

  // the latest trade, drawn as a line between the two players for a few seconds
  const [arc, setArc] = useState<{ a: string; b: string; key: number } | null>(null);
  const lastTrade = useRef(view.trades.length);
  useEffect(() => {
    if (view.trades.length > lastTrade.current) {
      const t = view.trades.at(-1)!;
      setArc({ a: t.a, b: t.b, key: t.n });
      const timer = setTimeout(() => setArc(null), 4500);
      lastTrade.current = view.trades.length;
      return () => clearTimeout(timer);
    }
    lastTrade.current = view.trades.length;
  }, [view.trades.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // my display in the vitrine, my reserve as a hand
  const mySold = showSales ? soldBy(view, view.me, lang) : [];
  const soldUids = new Set(mySold.map((s) => s.uid));
  const vitrine: { c: CardInst; value?: number; dim?: boolean; lines?: string[]; sold?: boolean; gone?: boolean }[] = showSales
    ? [...mySold.map((s) => ({ c: { uid: s.uid, card: s.card }, value: valued ? s.value : undefined, lines: valued ? s.lines : undefined, sold: true, gone: eyeTook(s) })), ...m.display.filter((c) => !soldUids.has(c.uid)).map((c) => ({ c, dim: true }))]
    : m.display.map((c) => ({ c }));
  const VCW = 74; // cards in your vitrine are always this size; the row scrolls when full
  const hand = m.reserve.filter((c) => !soldUids.has(c.uid));
  // cards that changed hands face up this turn are marked New wherever they landed
  const newUids = new Set(view.phase === "trade" ? view.trades.filter((t) => t.turn === view.turn).flatMap((t) => [...t.aGave.display, ...t.bGave.display]).map((c) => c.uid) : []);

  const canSell = view.phase === "sell" && !m.locked;
  const onMine = (c: CardInst) => {
    if (canSell) { play("tick"); return sale.selected.has(c.uid) ? sale.remove(c.uid) : sale.add(c); }
  };

  const ready = watching ? null : readyAction(view, sale, t);

  return (
    <div className="board" style={{ top: (H - STAGE_H) / 2, height: STAGE_H }}>
      {/* the wall */}
      <div className="wall" />
      {others.map((p, j) => {
        const st = statusOf(view, p, t);
        const sold = showSales ? soldBy(view, p.seat, lang) : [];
        const sUids = new Set(sold.map((s) => s.uid));
        const items: { c: CardInst; value?: number; dim?: boolean; lines?: string[]; gone?: boolean }[] = showSales
          ? [...sold.map((s) => ({ c: { uid: s.uid, card: s.card }, value: valued ? s.value : undefined, lines: valued ? s.lines : undefined, gone: eyeTook(s) })), ...p.display.filter((c) => !sUids.has(c.uid)).map((c) => ({ c, dim: true }))]
          : p.display.map((c) => ({ c }));
        const rows = shelve(items, best.cols, nRows);
        const focus = overlay?.kind === "inspect" && overlay.seat === p.seat || arc && (arc.a === p.seat || arc.b === p.seat);
        return (
          <div key={p.seat} className={`cabinet ${focus ? "focus" : ""}`} style={{ left: x0 + j * (cabW + gap), width: cabW }}>
            <div className="cab-head">
              <span className={`portrait ${st.ready ? "is-ready" : ""} ${view.connected.includes(p.seat) ? "" : "away"}`} title={view.connected.includes(p.seat) ? t("Online", "En ligne") : t("Offline", "Hors ligne")}>{p.name[0]}</span>
              <div className="cab-who">
                <span className="cab-name">{p.name} <b>{fmt(p.gold)}</b></span>
                <span className={`cab-status ${st.ready ? "is-ready" : ""}`}>{st.text}</span>
              </div>
              <div className="cab-hand" title={t(`${p.reserveCount} in reserve`, `${p.reserveCount} en réserve`)}>
                {Array.from({ length: p.reserveCount }, (_, i) => {
                  const off = i - (p.reserveCount - 1) / 2;
                  return <Back key={i} w={22} style={{ transform: `rotate(${off * 10}deg) translateY(${Math.abs(off) * 2}px)` }} />;
                })}
              </div>
            </div>
            <div className={`cab-glass ${rows.length > nRows ? "scrolls" : ""}`} role="button" tabIndex={0} aria-label={t(`Open ${p.name}'s display`, `Ouvrir la vitrine de ${p.name}`)}
              onClick={() => setOverlay({ kind: "inspect", seat: p.seat })}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOverlay({ kind: "inspect", seat: p.seat }); } }}>
              {rows.map((row, ri) => (
                <div key={ri} className="shelf" style={{ height: Math.floor(230 / nRows), gap: 6 }}>
                  {row.map((it) => (
                    <Card key={it.c.uid} id={it.c.card} uid={it.c.uid} lang={lang} w={best.cw} dim={it.dim} lines={it.lines}
                      value={it.value} badge={it.gone ? { text: t("destroyed", "détruit"), tone: "info" } : newUids.has(it.c.uid) ? { text: t("New", "Nouveau"), tone: "new" } : undefined} />
                  ))}
                </div>
              ))}
            </div>
            <span className="cab-count">{t(`${p.display.length} card${p.display.length === 1 ? "" : "s"}`, `${p.display.length} carte${p.display.length > 1 ? "s" : ""}`)}{rows.length > nRows ? t(" · scroll for more", " · faites défiler") : ""}</span>
          </div>
        );
      })}

      {/* the table */}
      <div className="marble" />

      <div className="piles">
        <div className="pile" title={t("The deck", "La pioche")}>
          <span className="pile-stack">{[8, 4, 0].map((o) => <Back key={o} w={76} style={{ left: o, top: o }} />)}</span>
          <span className="pile-label">{t("Deck", "Pioche")} · {view.deckCount}</span>
        </div>
        <button className="pile" onClick={() => setOverlay({ kind: "discard" })} title={t("See the discard pile", "Voir la défausse")}>
          {view.discard.length
            ? <Card id={view.discard.at(-1)!.card} uid={view.discard.at(-1)!.uid} lang={lang} w={72} className="tilt" />
            : <span className="pile-empty" />}
          <span className="pile-label">{t("Discard", "Défausse")} · {view.discard.length}</span>
        </button>
      </div>

      <div className="plaque">
        <span className="plaque-title">{view.phase === "finished" ? t("Game over", "Partie terminée") : t(`Turn ${view.turn} of ${view.lastTurn}`, `Tour ${view.turn} sur ${view.lastTurn}`)}</span>
        <div className="steps">
          {(["draw", "trade", "sell"] as const).map((ph) => (
            <span key={ph} className={view.phase === ph || (ph === "sell" && (view.phase === "actions" || view.phase === "results")) ? "on" : ""}>{{ draw: t("Draw", "Pioche"), trade: t("Trade", "Échange"), sell: t("Sell", "Vente") }[ph]}</span>
          ))}
        </div>
        {(view.phase === "sell" || view.phase === "actions" || view.phase === "results") && (
          <div className="steps sub" title={t("The Sell phase's 4 steps", "Les 4 étapes de la phase de vente")}>
            {([["sell", t("1 Choose", "1 Choisir")], ["actions", view.actionLevel ? t(`2 Actions · Priority +${view.actionLevel}`, `2 Actions · Priorité +${view.actionLevel}`) : t("2 Actions", "2 Actions")], ["results", t("3 The sale", "3 La vente")], ["after", t("4 After the sale", "4 Après la vente")]] as const).map(([ph, label]) => (
              <span key={ph} className={view.phase === ph ? "on" : ""}>{label}</span>
            ))}
          </div>
        )}
        <span className="plaque-note">
          {view.firstTrade
            ? t(`First trade: ${nameOf(view, view.firstTrade.a)} & ${nameOf(view, view.firstTrade.b)}, +${view.firstTrade.amount} each${view.firstTrade.stolenBy ? ` (stolen by ${nameOf(view, view.firstTrade.stolenBy)})` : ""}`,
              `Premier échange : ${nameOf(view, view.firstTrade.a)} et ${nameOf(view, view.firstTrade.b)}, +${view.firstTrade.amount} chacun${view.firstTrade.stolenBy ? ` (volé par ${nameOf(view, view.firstTrade.stolenBy)})` : ""}`)
            : view.phase === "finished" ? "" : t(`First trade pays ${50 * view.turn} to both`, `Le premier échange rapporte ${50 * view.turn} à chacun`)}
        </span>
      </div>

      <div className="middle">
        <Center view={view} send={send} lang={lang} sale={sale} setOverlay={setOverlay} />
      </div>

      {watching && <Backstage view={view} lang={lang} />}

      {!watching && <>
      <div className="vitrine">
        <span className="vitrine-label">{showSales && !valued ? t("Your sale · its value is worked out once Step 2 is done", "Votre vente · sa valeur est calculée une fois l'étape 2 terminée")
            : showSales ? t(`Your sale · +${fmt(view.results?.players.find((p) => p.id === view.me)?.total ?? 0)}`, `Votre vente · +${fmt(view.results?.players.find((p) => p.id === view.me)?.total ?? 0)}`)
            : t(`Your display · ${m.display.length} card${m.display.length === 1 ? "" : "s"} · everyone sees it`, `Votre vitrine · ${m.display.length} carte${m.display.length > 1 ? "s" : ""} · visible par tous`)}</span>
        <div className="vitrine-row">
          {vitrine.length > 0 && <Carousel gap={8} label={t("cards on your display", "cartes de votre vitrine")}>{vitrine.map((it) => (
            <Card key={it.c.uid} id={it.c.card} uid={it.c.uid} lang={lang} w={VCW} dim={it.dim} value={it.value} lines={it.lines}
              selected={sale.selected.has(it.c.uid) && view.phase === "sell"}
              badge={view.phase === "sell" && sale.selected.has(it.c.uid) ? { text: "✓", tone: "sel" } : it.gone ? { text: t("destroyed", "détruit"), tone: "info" } : newUids.has(it.c.uid) ? { text: t("New", "Nouveau"), tone: "new" } : undefined}
              onClick={canSell ? () => onMine(it.c) : undefined}>
              {view.phase === "trade" && <AbilityButton c={it.c} view={view} send={send} />}
            </Card>
          ))}</Carousel>}
          {!vitrine.length && <span className="empty-note">{t("Nothing on display", "Rien en vitrine")}</span>}
        </div>
      </div>

      <div className="hand-label">{t(`Your reserve · only you see it · ${m.reserve.length} of 4`, `Votre réserve · vous seul la voyez · ${m.reserve.length} sur 4`)}</div>
      {hand.map((c, i) => {
        const n = hand.length, off = i - (n - 1) / 2;
        const sel = view.phase === "sell" && sale.selected.has(c.uid);
        return (
          <div key={c.uid} className="hand-card" style={{ left: Math.round(cx + off * 104 - 58), top: Math.round(762 + off * off * 7 - (sel ? 24 : 0)), transform: `rotate(${off * 6}deg)`, zIndex: 4 + i }}>
            <Card id={c.card} uid={c.uid} lang={lang} w={116} selected={sel}
              badge={sel ? { text: t("✓ selling", "✓ vendu"), tone: "sel" } : undefined}
              onClick={canSell ? () => onMine(c) : undefined}>
              {view.phase === "trade" && (
                <span className="hand-actions">
                  <button className="mini" onClick={(e) => { e.stopPropagation(); send({ type: "reveal", uid: c.uid }); }}>{t("Reveal", "Révéler")}</button>
                  <AbilityButton c={c} view={view} send={send} inline />
                </span>
              )}
            </Card>
          </div>
        );
      })}
      </>}

      {arc && <TradeArc from={cabCenter(arc.a)} to={cabCenter(arc.b)} key={arc.key} />}

      <div className="you">
        <span className={`portrait big ${!watching && statusOf(view, me, t).ready ? "is-ready" : ""}`}>{me.name[0]}</span>
        <div className="you-who">
          <span className="you-name">{me.name} <i>{watching ? t("(watching)", "(spectateur)") : t("(you)", "(vous)")}</i></span>
          <span className="you-gold">{watching ? t("You see every player's hidden cards", "Vous voyez les cartes cachées de tous") : t(`${fmt(me.gold)} gold`, `${fmt(me.gold)} or`)}</span>
          <div className="you-btns">
            <button className="btn small" onClick={() => openDrawer("log")}>{t("Log and chat", "Journal et chat")}{unread > 0 && <b className="badge">{unread}</b>}</button>
            {!watching && <button className="btn small" onClick={() => openDrawer("tools")} disabled={view.phase === "finished"}>{t("Tools", "Outils")}</button>}
            <button className="btn small" onClick={copyInvite} title={t("Copy the link to this game", "Copier le lien de cette partie")}>{copied ? t("Copied", "Copié") : t("Invite", "Inviter")}</button>
            <SoundSwitch />
            <LangSwitch />
          </div>
        </div>
        {status !== "online" && <span className="offline">{t("Reconnecting…", "Reconnexion…")}</span>}
      </div>

      {watching && view.phase !== "finished" && (
        <div className="ready-box">
          <span className="watch-badge">{t("Spectator", "Spectateur")}</span>
          <span className="ready-sub">{t("You're watching: the players can't see what you see.", "Vous regardez : les joueurs ne voient pas ce que vous voyez.")}</span>
        </div>
      )}
      {ready && (
        <div className="ready-box">
          <button className={`ready ${ready.on ? "on" : ""}`} disabled={!!ready.disabled} onClick={() => send(ready.act)} aria-pressed={ready.on}>{ready.label}</button>
          <span className="ready-sub">{ready.disabled ?? ready.sub}</span>
        </div>
      )}
    </div>
  );
}

export const nameOf = (view: PlayerView, seat: string) =>
  view.players.find((p) => p.seat === seat)?.name ?? view.spectators?.find((s) => s.seat === seat)?.name ?? seat;
/** A card named by id (pending prompts store the id; older games stored the English name). */
export const nameOfCard = (idOrName: string, lang: Lang) => {
  const c = catalog.get(idOrName) ?? [...catalog.values()].find((x) => x.name === idOrName);
  return c ? (lang === "fr" && c.fr.name ? c.fr.name : c.name) : idOrName;
};

const ABILITY: Record<string, { label: [string, string]; where: "any" | "reserve" }> = {
  captain_kidds_lost_treasure: { label: ["Destroy, draw 2", "Détruire, piocher 2"], where: "any" },
  explorers_golden_compass: { label: ["Search the deck", "Fouiller la pioche"], where: "any" },
  omen_stone: { label: ["Use (destroy, draw 3)", "Utiliser (détruire, piocher 3)"], where: "any" },
  shadow_double: { label: ["Use (reshuffle, draw 9)", "Utiliser (remélanger, piocher 9)"], where: "any" },
  spymasters_mirror: { label: ["Reveal: everyone reveals 1", "Révéler : chacun en révèle 1"], where: "reserve" },
  shadow_purse: { label: ["Steal the commission", "Voler la commission"], where: "reserve" },
};

function AbilityButton({ c, view, send, inline }: { c: CardInst; view: PlayerView; send: Send; inline?: boolean }) {
  const { t } = useT();
  const a = ABILITY[c.card];
  const inReserve = view.mine.reserve.some((x) => x.uid === c.uid);
  if (!a || (a.where === "reserve" && !inReserve)) return null;
  const ft = view.firstTrade;
  if (c.card === "explorers_golden_compass") {
    // after a trade: pick one of the artefacts you just received; its Set is what you search the deck for
    const got = [...new Set(view.mine.lastReceived ?? [])];
    if (!got.length) return null;
    return (
      <span className={inline ? "" : "on-card"}>
        {got.map((id) => <button key={id} className="mini" onClick={(e) => { e.stopPropagation(); send({ type: "ability", uid: c.uid, target: id }); }}>{t(`Search: ${nameOfCard(id, "en")}'s Set`, `Fouiller : collection de ${nameOfCard(id, "fr")}`)}</button>)}
      </span>
    );
  }
  if (c.card === "shadow_purse") {
    if (!ft || ft.stolenBy || ft.a === view.me || ft.b === view.me) return null;
    return (
      <span className={inline ? "" : "on-card"}>
        {[ft.a, ft.b].map((s) => <button key={s} className="mini" onClick={(e) => { e.stopPropagation(); send({ type: "ability", uid: c.uid, target: s }); }}>{t(`Steal from ${nameOf(view, s)}`, `Voler à ${nameOf(view, s)}`)}</button>)}
      </span>
    );
  }
  return <button className={`mini ${inline ? "" : "on-card"}`} onClick={(e) => { e.stopPropagation(); send({ type: "ability", uid: c.uid }); }}>{t(...a.label)}</button>;
}

function TradeArc({ from, to }: { from: { x: number; y: number }; to: { x: number; y: number } }) {
  const { W } = useStage();
  const vertical = Math.abs(from.x - to.x) < 80;
  const mx = (from.x + to.x) / 2 + (vertical ? 260 : 0), my = vertical ? (from.y + to.y) / 2 : Math.max(from.y, to.y) + 150;
  const d = `M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`;
  return (
    <svg className="arc" width={W} height={STAGE_H} viewBox={`0 0 ${W} ${STAGE_H}`} aria-hidden>
      <path d={d} className="arc-glow" />
      <path d={d} className="arc-line" />
    </svg>
  );
}

function readyAction(view: PlayerView, sale: SaleDraft, t: T): { label: string; sub: string; on: boolean; disabled?: string; act: Action } | null {
  const m = view.mine;
  const waitingFor = (ok: (p: PublicPlayer) => boolean) => {
    const w = view.players.filter((p) => !ok(p)).map((p) => (p.seat === view.me ? t("you", "vous") : p.name));
    return w.length ? t(`Waiting for ${w.join(", ")}`, `En attente de ${w.join(", ")}`) : "";
  };
  const change = t("click to change", "cliquez pour modifier");
  switch (view.phase) {
    case "draw": {
      const mustDestroy = m.pending.find((x) => x.kind === "destroy");
      if (mustDestroy) return { label: t("Ready", "Prêt"), sub: "", on: false, disabled: t(`First destroy ${mustDestroy.count} (${nameOfCard(mustDestroy.source, "en")})`, `Détruisez d'abord ${mustDestroy.count} artéfacts (${nameOfCard(mustDestroy.source, "fr")})`), act: { type: "unplace" } };
      return m.placed
        ? { label: t("Ready ✓", "Prêt ✓"), sub: `${waitingFor((p) => p.placed)} · ${change}`, on: true, act: { type: "unplace" } }
        : { label: t("Ready", "Prêt"), sub: t("Places your new cards", "Place vos nouvelles cartes"), on: false, act: { type: "place", reserve: sale.hide } };
    }
    case "trade":
      if (m.pending.length) return { label: t("Done trading", "Fin des échanges"), sub: "", on: false, disabled: t("First answer what's waiting for you", "Répondez d'abord à ce qui vous attend"), act: { type: "doneTrading", done: true } };
      return m.doneTrading
        ? { label: t("Done trading ✓", "Fin des échanges ✓"), sub: `${waitingFor((p) => p.doneTrading)} · ${t("click to trade again", "cliquez pour reprendre")}`, on: true, act: { type: "doneTrading", done: false } }
        : { label: t("Done trading", "Fin des échanges"), sub: t("You can still answer offers afterwards", "Vous pourrez encore répondre aux offres"), on: false, act: { type: "doneTrading", done: true } };
    case "sell": {
      const k = walkSale(sale.sale).length;
      return m.locked
        ? { label: t("Sale confirmed ✓", "Vente confirmée ✓"), sub: `${waitingFor((p) => p.locked)} · ${change}`, on: true, act: { type: "lock", locked: false } }
        : { label: t("Confirm sale", "Confirmer la vente"), sub: sale.problems[0] ?? (k ? t(`${k} card${k > 1 ? "s" : ""} · nobody sees them yet`, `${k} carte${k > 1 ? "s" : ""} · personne ne les voit encore`) : t("Selling nothing is allowed", "Vous pouvez ne rien vendre")), on: false, disabled: sale.problems.length ? sale.problems[0] : undefined, act: { type: "lock", locked: true } };
    }
    case "results":
      return m.confirmed
        ? { label: t("Next turn ✓", "Tour suivant ✓"), sub: waitingFor((p) => p.confirmed), on: true, act: { type: "confirm", confirmed: false } }
        : { label: view.turn >= view.lastTurn ? t("Finish the game", "Terminer la partie") : t("Next turn", "Tour suivant"), sub: t("Gold is paid when everyone has clicked", "L'or est versé quand tout le monde a cliqué"), on: false, act: { type: "confirm", confirmed: true } };
    default: return null;
  }
}

/** Turns the sound effects on or off (remembered in this browser). */
function SoundSwitch() {
  const { t } = useT();
  const [on, setOn] = useSoundOn();
  const label = on ? t("Sound on: click to mute", "Son activé : cliquez pour couper") : t("Sound off: click to turn on", "Son coupé : cliquez pour l'activer");
  return (
    <button type="button" className={`sound-switch ${on ? "on" : ""}`} onClick={() => setOn(!on)} aria-pressed={on} aria-label={label} title={label}>
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor" />
        {on
          ? <><path d="M13 7a4 4 0 0 1 0 6" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" /><path d="M15.2 5a7 7 0 0 1 0 10" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" /></>
          : <path d="M13 7.5l5 5m0-5l-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />}
      </svg>
    </button>
  );
}
