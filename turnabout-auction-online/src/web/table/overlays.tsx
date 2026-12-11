// Everything that opens on top of the table: a player's display, the trade builder, an offer,
// sale details, the discard pile, the end of the game and the game record.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ManualEntry } from "../../engine/types.js";
import { effectiveCard, walkSale } from "../../game/validate.js";
import type { CardInst, PlayerView } from "../../game/types.js";
import { catalog, ChoiceControls, HAS_CHOICE, hasUnveilChoices, nameOf as cardNameOf, UnveilChoices, type Lang } from "../shared.js";
import { useT } from "../i18n.js";
import { pick } from "../../i18n.js";
import { downloadGameData, getToken, ServerError } from "./net.js";
import { Back, Card } from "./cards.js";
import { describeSide, cardOfFor } from "./panels.js";
import { nameOf, nameOfCard, resultsIn, soldBy, type Send } from "./Table.js";

export interface TradeDraft {
  to: string;
  give: { display: string[]; reserve: string[]; gold: number };
  ask: { display: string[]; gold: number };
  note: string;
  counterOf?: string;
}
export const emptyDraft = (to: string): TradeDraft => ({ to, give: { display: [], reserve: [], gold: 0 }, ask: { display: [], gold: 0 }, note: "" });

/** Seconds left before you can propose to `seat` again (0 when you can), counting down live. */
export function useCooldown(view: PlayerView, seat: string): number {
  const ms = view.offerCooldown?.[seat] ?? 0;
  const [until, setUntil] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => { setUntil(ms > 0 ? Date.now() + ms : 0); }, [view, ms]);
  const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  useEffect(() => {
    if (!left) return;
    const t = setTimeout(() => tick((n) => n + 1), 250);
    return () => clearTimeout(t);
  });
  return left;
}

function Modal({ title, sub, children, close, wide }: { title: ReactNode; sub?: ReactNode; children: ReactNode; close: () => void; wide?: boolean }) {
  const { t } = useT();
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [close]);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          {sub && <span className="modal-sub">{sub}</span>}
          <button className="modal-x" onClick={close} aria-label={t("Close", "Fermer")}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

const toggleIn = (list: string[], uid: string) => (list.includes(uid) ? list.filter((u) => u !== uid) : [...list, uid]);

function Gold({ value, set, max, label }: { value: number; set: (n: number) => void; max: number; label: string }) {
  const { t } = useT();
  return (
    <label className="gold-input">
      <span>{label}</span>
      <button type="button" className="btn small" onClick={() => set(Math.max(0, value - 10))} aria-label={t("10 less", "10 de moins")}>−</button>
      <input type="number" min={0} max={max} step={10} value={value} onChange={(e) => set(Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))))} />
      <button type="button" className="btn small" onClick={() => set(Math.min(max, value + 10))} aria-label={t("10 more", "10 de plus")}>+</button>
      <span className="quiet small">{t(`of ${max}`, `sur ${max}`)}</span>
    </label>
  );
}

// ---------------- a player's whole display ----------------

export function Inspect({ view, seat, lang, close, propose }: { view: PlayerView; seat: string; lang: Lang; close: () => void; propose: (d: TradeDraft) => void }) {
  const { t, n } = useT();
  const p = view.players.find((x) => x.seat === seat)!;
  const [ask, setAsk] = useState<string[]>([]);
  const canTrade = view.phase === "trade" && !view.spectating;
  const hidden = view.everyone?.find((x) => x.seat === seat)?.reserve;
  const wait = useCooldown(view, seat);
  const w = 100;
  return (
    <Modal title={t(`${p.name}'s display`, `Vitrine de ${p.name}`)} sub={t(`${p.display.length} card${p.display.length === 1 ? "" : "s"} · ${p.reserveCount} in reserve · ${n(p.gold)} gold`, `${p.display.length} carte${p.display.length > 1 ? "s" : ""} · ${p.reserveCount} en réserve · ${n(p.gold)} or`)} close={close} wide>
      <div className="grid-cards" style={{ gridTemplateColumns: `repeat(auto-fill, ${w}px)` }}>
        {p.display.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={w} selected={ask.includes(c.uid)} onClick={canTrade ? () => setAsk(toggleIn(ask, c.uid)) : undefined} />)}
        {hidden
          ? hidden.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={w} className="facedown-mark" />)
          : Array.from({ length: p.reserveCount }, (_, i) => <Back key={i} w={w} className="dimmed" />)}
      </div>
      <div className="modal-foot">
        <span className="quiet">{canTrade ? (ask.length ? t(`${ask.length} card${ask.length > 1 ? "s" : ""} picked to ask for`, `${ask.length} carte${ask.length > 1 ? "s" : ""} choisie${ask.length > 1 ? "s" : ""} à demander`) : t("Hover to read · click cards you want to ask for", "Survolez pour lire · cliquez sur les cartes à demander")) : t("Hover any card to read it", "Survolez une carte pour la lire")}</span>
        <button className="btn" onClick={close}>{t("Close", "Fermer")}</button>
        {canTrade && <button className="btn primary" disabled={wait > 0} title={wait ? t(`${p.name} just declined your offer`, `${p.name} vient de refuser votre offre`) : undefined} onClick={() => propose({ ...emptyDraft(seat), ask: { display: ask, gold: 0 } })}>{wait ? t(`Propose again in ${wait} s`, `Nouvelle offre dans ${wait} s`) : t(`Propose a trade to ${p.name}`, `Proposer un échange à ${p.name}`)}</button>}
      </div>
    </Modal>
  );
}

// ---------------- building a trade ----------------

export function TradeBuilder({ view, send, lang, draft: start, close }: { view: PlayerView; send: Send; lang: Lang; draft: TradeDraft; close: () => void }) {
  const { t } = useT();
  const [d, setD] = useState<TradeDraft>(start);
  const them = view.players.find((x) => x.seat === d.to)!;
  const me = view.mine;
  const wait = useCooldown(view, d.to);
  const theirRoom = them.reserveCount + d.give.reserve.length;
  const empty = !d.give.display.length && !d.give.reserve.length && !d.give.gold && !d.ask.display.length && !d.ask.gold;
  const problem = theirRoom > 4 ? t(`${them.name}'s reserve would hold more than 4, so they can't take that many face-down cards.`, `La réserve de ${them.name} dépasserait 4 artéfacts : ce joueur ne peut pas recevoir autant de cartes face cachée.`)
    : wait ? t(`${them.name} just declined your offer. You can propose again in ${wait} s.`, `${them.name} vient de refuser votre offre. Vous pourrez en proposer une autre dans ${wait} s.`) : "";
  const w = 56;
  const sendIt = () => { send({ type: "offer", to: d.to, give: d.give, ask: d.ask, note: d.note, counterOf: d.counterOf }); close(); };
  return (
    <Modal title={d.counterOf ? t(`Counter-offer to ${them.name}`, `Contre-offre à ${them.name}`) : t(`Trade with ${them.name}`, `Échange avec ${them.name}`)} sub={t("Cards from your reserve go face down: they only see the back, and you can say anything about them.", "Les cartes de votre réserve sont données face cachée : l'autre joueur n'en voit que le dos, et vous pouvez en dire ce que vous voulez.")} close={close} wide>
      <div className="trade-sides">
        <section className="side">
          <h3>{t("You give", "Vous donnez")}</h3>
          <span className="side-label">{t("From your display (face up)", "De votre vitrine (face visible)")}</span>
          <div className="pick-row">
            {me.display.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={w} selected={d.give.display.includes(c.uid)} onClick={() => setD({ ...d, give: { ...d.give, display: toggleIn(d.give.display, c.uid) } })} />)}
            {!me.display.length && <span className="quiet small">{t("Nothing on display", "Rien en vitrine")}</span>}
          </div>
          <span className="side-label">{t("From your reserve (face down)", "De votre réserve (face cachée)")}</span>
          <div className="pick-row">
            {me.reserve.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={w} className="facedown-mark" selected={d.give.reserve.includes(c.uid)} onClick={() => setD({ ...d, give: { ...d.give, reserve: toggleIn(d.give.reserve, c.uid) } })} />)}
            {!me.reserve.length && <span className="quiet small">{t("Reserve empty", "Réserve vide")}</span>}
          </div>
          <Gold label={t("Gold", "Or")} value={d.give.gold} max={me.gold} set={(n) => setD({ ...d, give: { ...d.give, gold: n } })} />
        </section>
        <section className="side">
          <h3>{t(`${them.name} gives`, `${them.name} donne`)}</h3>
          <span className="side-label">{t(`From ${them.name}'s display`, `De la vitrine de ${them.name}`)}</span>
          <div className="pick-row">
            {them.display.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={w} selected={d.ask.display.includes(c.uid)} onClick={() => setD({ ...d, ask: { ...d.ask, display: toggleIn(d.ask.display, c.uid) } })} />)}
            {!them.display.length && <span className="quiet small">{t("Nothing on display", "Rien en vitrine")}</span>}
          </div>
          <span className="side-label">{t(`${them.name}'s reserve (${them.reserveCount}) is private. They can only offer it to you themselves.`, `La réserve de ${them.name} (${them.reserveCount}) est privée. Seul ce joueur peut vous en offrir des cartes.`)}</span>
          <Gold label={t("Gold", "Or")} value={d.ask.gold} max={them.gold} set={(n) => setD({ ...d, ask: { ...d.ask, gold: n } })} />
        </section>
      </div>
      <input className="note" value={d.note} maxLength={200} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder={t(`A word for ${them.name} (optional), e.g. "the scroll is worth more than it looks"`, `Un mot pour ${them.name} (facultatif), ex. : « ce parchemin vaut plus qu'il n'y paraît »`)} />
      <div className="modal-foot">
        <span className={problem ? "problem" : "quiet"}>{problem || (view.firstTrade ? "" : t(`If this is the first trade of the turn, you both get +${50 * view.turn} gold.`, `Si c'est le premier échange du tour, vous recevez chacun +${50 * view.turn} or.`))}</span>
        <button className="btn" onClick={close}>{t("Cancel", "Annuler")}</button>
        <button className="btn primary" disabled={empty || !!problem} onClick={sendIt}>{d.counterOf ? t("Send counter-offer", "Envoyer la contre-offre") : t("Send offer", "Envoyer l'offre")}</button>
      </div>
    </Modal>
  );
}

// ---------------- an offer to me ----------------

export function OfferDialog({ view, send, lang, id, close, counter }: { view: PlayerView; send: Send; lang: Lang; id: string; close: () => void; counter: (d: TradeDraft) => void }) {
  const { t } = useT();
  const o = view.offers.find((x) => x.id === id);
  if (!o) return null;
  const from = view.players.find((p) => p.seat === o.from)!;
  const cardOf = cardOfFor(view);
  const w = 76;
  return (
    <Modal title={t(`${from.name} offers you a trade`, `${from.name} vous propose un échange`)} sub={t("If you decline, they have to wait 15 seconds before proposing to you again.", "Si vous refusez, ce joueur devra attendre 15 secondes avant de vous refaire une offre.")} close={close} wide>
      <div className="trade-sides">
        <section className="side">
          <h3>{t("You get", "Vous recevez")}</h3>
          <div className="pick-row">
            {o.give.display.map((u) => <Card key={u} id={cardOf(u) ?? ""} uid={u} lang={lang} w={w} />)}
            {Array.from({ length: o.give.reserveCount }, (_, i) => <Back key={i} w={w} />)}
            {o.give.gold > 0 && <span className="gold-big">+{o.give.gold}</span>}
          </div>
          <span className="side-label">{describeSide(o.give.display, o.give.reserveCount, o.give.gold, lang, cardOf)}{o.give.reserveCount ? t(". Face-down cards go to your reserve; you see them once they're yours.", ". Les cartes face cachée vont dans votre réserve ; vous les verrez une fois qu'elles seront à vous.") : ""}</span>
        </section>
        <section className="side">
          <h3>{t("You give", "Vous donnez")}</h3>
          <div className="pick-row">
            {o.ask.display.map((u) => <Card key={u} id={cardOf(u) ?? ""} uid={u} lang={lang} w={w} />)}
            {o.ask.gold > 0 && <span className="gold-big">{o.ask.gold}</span>}
          </div>
          {!o.ask.display.length && !o.ask.gold && <span className="side-label">{t("Nothing: it's a gift.", "Rien : c'est un cadeau.")}</span>}
        </section>
      </div>
      {o.note && <p className="quote">{from.name}{t(":", " :")} {t(`“${o.note}”`, `« ${o.note} »`)}</p>}
      <div className="modal-foot">
        <span className="quiet">{view.firstTrade ? "" : t(`This would be the first trade of the turn: +${50 * view.turn} gold each.`, `Ce serait le premier échange du tour : +${50 * view.turn} or chacun.`)}</span>
        <button className="btn" onClick={() => { send({ type: "declineOffer", id: o.id }); close(); }}>{t("Decline", "Refuser")}</button>
        <button className="btn" onClick={() => counter({ to: o.from, give: { display: o.ask.display, reserve: [], gold: o.ask.gold }, ask: { display: o.give.display, gold: o.give.gold }, note: "", counterOf: o.id })}>{t("Counter", "Contre-offre")}</button>
        <button className="btn primary" onClick={() => { send({ type: "acceptOffer", id: o.id }); close(); }}>{t("Accept", "Accepter")}</button>
      </div>
    </Modal>
  );
}

// ---------------- sale details ----------------

export function SaleDetails({ view, send, lang, seat, close }: { view: PlayerView; send: Send; lang: Lang; seat: string; close: () => void }) {
  const { t, n } = useT();
  const p = view.players.find((x) => x.seat === seat)!;
  const pr = resultsIn(view, lang)?.players.find((x) => x.id === seat);
  const sold = soldBy(view, seat, lang);
  return (
    <Modal title={t(`${p.name}'s sale`, `Vente de ${p.name}`)} sub={pr ? t(`+${n(pr.total)} gold · ${n(p.gold)} → ${n(p.gold + pr.total)}`, `+${n(pr.total)} or · ${n(p.gold)} → ${n(p.gold + pr.total)}`) : ""} close={close} wide>
      {!sold.length && <p className="quiet">{t("Sold nothing this turn.", "Rien vendu ce tour-ci.")}</p>}
      <div className="details">
        {sold.map((s) => (
          <div key={s.uid} className="detail-row">
            <Card id={s.card} uid={s.uid} lang={lang} w={64} />
            <div className="detail-text">
              <b>{cardNameOf(s.card, lang)}</b>{s.destroyed && <span className="problem"> {t("destroyed", "détruit")}</span>}
              {s.lines.map((l, i) => <div key={i} className="line">{l}</div>)}
            </div>
            <span className="detail-value">{s.value}</span>
          </div>
        ))}
      </div>
      {pr && (pr.gold.length > 0 || pr.cappedFrom || pr.destroyed.some((d) => d.from !== "sale") || pr.nextTurn.length > 0) && (
        <div className="detail-extra">
          {pr.cappedFrom && <div>{t(`${nameOfCard("serpents_eye", "en")} cap: ${pr.cappedFrom} → ${pr.saleTotal}`, `Plafond de l'${nameOfCard("serpents_eye", "fr")} : ${pr.cappedFrom} → ${pr.saleTotal}`)}</div>}
          {pr.gold.map((g, i) => <div key={i}>{g.afterSale ? t("After the sale: ", "Après la vente : ") : ""}{g.source}{t(":", " :")} {g.amount >= 0 ? "+" : ""}{g.amount} {t("gold", "or")}</div>)}
          {pr.destroyed.filter((d) => d.from !== "sale").map((d) => <div key={d.uid}>{d.from === "afterSale" ? t("After the sale, destroyed from hand:", "Après la vente, détruit dans la main :") : t("Destroyed from hand:", "Détruit dans la main :")} {d.name} ({d.by})</div>)}
          {pr.nextTurn.map((x, i) => <div key={i}>{t("Next turn:", "Au prochain tour :")} {x.effect} ({x.source})</div>)}
        </div>
      )}
      {seat === view.me && <MyChoices view={view} send={send} lang={lang} />}
      <div className="modal-foot"><span /><button className="btn" onClick={close}>{t("Close", "Fermer")}</button></div>
    </Modal>
  );
}

function MyChoices({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const { t } = useT();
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
  const sales = view.players.map((p) => ({ owner: p.name, sale: view.sales?.[p.seat] ?? [] }));
  const myRes = resultsIn(view, lang)?.players.find((p) => p.id === view.me);
  const myUnits = myRes?.units ?? [];
  const gone = new Set((resultsIn(view, lang)?.players ?? []).flatMap((x) => x.destroyed.filter((d) => d.from === "sale").map((d) => d.uid)));
  const withChoice = items.filter((n) => HAS_CHOICE.has(effectiveCard(n, mySale, catalog).id));
  if (!withChoice.length && !hasUnveilChoices(sales, mySale, myUnits, gone) && !myRes?.manual.length) return null;
  return (
    <fieldset className="choices" disabled={me.confirmed}>
      <legend>{t("Your choices", "Vos choix")}{me.confirmed ? t(" (click Next turn ✓ again to change them)", " (cliquez de nouveau sur Tour suivant ✓ pour les modifier)") : ""}</legend>
      {withChoice.map((n) => {
        const card = effectiveCard(n, mySale, catalog);
        return (
          <div key={n.uid} className="choice"><b>{cardNameOf(card.id, lang)}</b>
            <ChoiceControls lang={lang} cardId={card.id} uid={n.uid} choice={choices[n.uid]} setChoice={(v) => setChoices((c) => ({ ...c, [n.uid]: v }))}
              items={items.map((x) => ({ uid: x.uid, label: cardNameOf(effectiveCard(x, mySale, catalog).id, lang), set: effectiveCard(x, mySale, catalog).set }))}
              kept={kept.map((k) => ({ uid: k.uid, label: cardNameOf(k.card, lang) }))} sets={sets} others={others.map((o) => ({ uid: o.seat, label: o.name }))} />
          </div>
        );
      })}
      <UnveilChoices withEye={false} sales={sales} mine={mySale} myUnits={myUnits} gone={gone} choices={choices} setChoice={(k, v) => setChoices((c) => ({ ...c, [k]: v }))} lang={lang} />
      {myRes?.manual.map((mm) => (
        <div key={mm.uid} className="choice"><b>{mm.card}</b> <span className="quiet">{mm.status === "outdated" ? t("changed since the app was updated", "modifiée depuis la dernière mise à jour de l'app") : t("not automated", "pas automatisée")}{t(": enter its effect", " : saisissez son effet")}</span>
          {(["flat", "mult", "gold"] as const).map((k) => (
            <label key={k}>{k === "flat" ? t("+ sell value", "+ valeur de vente") : k === "mult" ? t("× multiplier", "× multiplicateur") : t("+ gold", "+ or")}
              <input type="number" value={manual[mm.uid]?.[k] ?? ""} onChange={(e) => setManual((x) => ({ ...x, [mm.uid]: { ...x[mm.uid], [k]: Number(e.target.value) || undefined } }))} />
            </label>
          ))}
        </div>
      ))}
    </fieldset>
  );
}

// ---------------- discard pile ----------------

export function DiscardBrowser({ view, lang, close }: { view: PlayerView; lang: Lang; close: () => void }) {
  const { t } = useT();
  const cards: CardInst[] = [...view.discard].reverse();
  return (
    <Modal title={t("Discard pile", "Défausse")} sub={t(`${cards.length} card${cards.length === 1 ? "" : "s"}, latest first`, `${cards.length} carte${cards.length > 1 ? "s" : ""}, la plus récente en premier`)} close={close} wide>
      <div className="grid-cards" style={{ gridTemplateColumns: "repeat(auto-fill, 84px)" }}>
        {cards.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={84} />)}
      </div>
      {!cards.length && <p className="quiet">{t("Empty.", "Vide.")}</p>}
      <div className="modal-foot"><span /><button className="btn" onClick={close}>{t("Close", "Fermer")}</button></div>
    </Modal>
  );
}

// ---------------- end of the game ----------------

/** "Download game data": a zip with the whole game as JSON and as spreadsheet tables. */
function DownloadData({ view, primary }: { view: PlayerView; primary?: boolean }) {
  const { t, lang } = useT();
  const [state, setState] = useState<"idle" | "busy" | "done" | string>("idle");
  const go = async () => {
    setState("busy");
    try {
      await downloadGameData(view.id, getToken(view.id) ?? "");
      setState("done");
    } catch (e) {
      setState(e instanceof ServerError ? pick(e.text, lang) : t("Couldn't reach the game server.", "Impossible de joindre le serveur de jeu."));
    }
  };
  const err = state !== "idle" && state !== "busy" && state !== "done" ? state : null;
  return (
    <>
      <button className={`btn ${primary ? "primary" : ""}`} disabled={state === "busy"} onClick={go}
        title={t("The whole game as a zip: every event, trade, offer and sale, as JSON and CSV tables", "Toute la partie dans un zip : chaque événement, échange, offre et vente, en JSON et en tableaux CSV")}>
        {state === "busy" ? t("Preparing…", "Préparation…") : state === "done" ? t("Downloaded ✓", "Téléchargé ✓") : t("Download game data", "Télécharger les données")}
      </button>
      {err && <span className="problem small">{err}</span>}
    </>
  );
}

export function Winner({ view, send, close, openLedger }: { view: PlayerView; send: Send; close: () => void; openLedger: () => void }) {
  const { t, n, lang } = useT();
  const ranked = [...view.players].sort((a, b) => b.gold - a.gold);
  const winners = view.winners.map((s) => nameOf(view, s));
  const ordinal = (k: number) => (lang === "fr" ? (k === 1 ? "1er" : `${k}e`) : `${k}${["st", "nd", "rd"][k - 1] ?? "th"}`);
  const podium = [ranked[1], ranked[0], ranked[2]].filter(Boolean);
  const place = (seat: string) => ranked.findIndex((p) => p.seat === seat) + 1;
  const bestSale = [...view.players].sort((a, b) => b.stats.bestSale - a.stats.bestSale)[0];
  const mostTrades = [...view.players].sort((a, b) => b.stats.trades - a.stats.trades)[0];
  const biggest = [...view.players].sort((a, b) => b.display.length - a.display.length)[0];
  const isHost = view.me === view.host;
  return (
    <div className="scrim win">
      <div className="winbox" role="dialog" aria-modal="true">
        <span className="win-kicker">{t("The sale is closed", "La vente est close")}</span>
        <h1>{winners.join(t(" and ", " et "))} {winners.length > 1 ? t("share the win", "se partagent la victoire") : t("wins", "gagne")}</h1>
        <div className="podium">
          {podium.map((p) => (
            <div key={p.seat} className={`podium-col p${place(p.seat)}`}>
              <span className="portrait big">{p.name[0]}</span>
              <b>{p.name}{p.seat === view.me ? t(" (you)", " (vous)") : ""}</b>
              <span>{t(`${n(p.gold)} gold`, `${n(p.gold)} or`)}</span>
              <div className="step">{ordinal(place(p.seat))}</div>
            </div>
          ))}
        </div>
        {ranked.length > 3 && <div className="rest">{ranked.slice(3).map((p, i) => <span key={p.seat}><b>{ordinal(i + 4)}</b> {p.name} · {n(p.gold)}</span>)}</div>}
        <div className="stats">
          {bestSale?.stats.bestSale > 0 && <span>{t(`Best sale: ${bestSale.name}, ${n(bestSale.stats.bestSale)} (turn ${bestSale.stats.bestSaleTurn})`, `Meilleure vente : ${bestSale.name}, ${n(bestSale.stats.bestSale)} (tour ${bestSale.stats.bestSaleTurn})`)}</span>}
          {mostTrades?.stats.trades > 0 && <span>{t(`Most trades: ${mostTrades.name}, ${mostTrades.stats.trades}`, `Plus d'échanges : ${mostTrades.name}, ${mostTrades.stats.trades}`)}</span>}
          {biggest && <span>{t(`Biggest display: ${biggest.name}, ${biggest.display.length} cards`, `Plus grande vitrine : ${biggest.name}, ${biggest.display.length} cartes`)}</span>}
        </div>
        <div className="modal-foot center">
          <button className="btn" onClick={openLedger}>{t("Game record", "Historique de la partie")}</button>
          <DownloadData view={view} />
          <button className="btn" onClick={() => { location.hash = "#/"; }}>{t("Back to the lobby", "Retour à l'accueil")}</button>
          {isHost ? <button className="btn primary" onClick={() => send({ type: "rematch" })}>{t("Play again", "Rejouer")}</button> : <span className="quiet">{t("The host can start a new game.", "L'hôte peut lancer une nouvelle partie.")}</span>}
          <button className="btn" onClick={close}>{t("Look at the table", "Regarder la table")}</button>
        </div>
      </div>
    </div>
  );
}

export function Ledger({ view, close }: { view: PlayerView; close: () => void }) {
  const { t, n, lang } = useT();
  const ranked = [...view.players].sort((a, b) => b.gold - a.gold);
  return (
    <Modal title={t("Game record", "Historique de la partie")} sub={t("What every sale earned, turn by turn", "Ce que chaque vente a rapporté, tour par tour")} close={close} wide>
      <table className="ledger">
        <thead><tr><th>{t("Player", "Joueur")}</th>{view.turns.map((x) => <th key={x.turn}>{t(`Turn ${x.turn}`, `Tour ${x.turn}`)}</th>)}<th>{t("Gold", "Or")}</th></tr></thead>
        <tbody>
          {ranked.map((p) => (
            <tr key={p.seat} className={view.winners.includes(p.seat) ? "win" : ""}>
              <td>{p.name}</td>
              {view.turns.map((x) => <td key={x.turn} title={x.sales[p.seat]?.cards.map((c) => nameOfCard(c, lang)).join(", ")}>+{n(x.sales[p.seat]?.total ?? 0)}</td>)}
              <td><b>{n(p.gold)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="modal-foot">
        <span className="quiet small">{view.phase === "finished" ? t("For analysis: every event, trade, offer and sale, as JSON and spreadsheet tables.", "Pour l'analyse : chaque événement, échange, offre et vente, en JSON et en tableaux.") : ""}</span>
        {view.phase === "finished" && <DownloadData view={view} />}
        <button className="btn" onClick={close}>{t("Close", "Fermer")}</button>
      </div>
    </Modal>
  );
}
