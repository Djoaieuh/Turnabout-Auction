// The middle of the table: what the current phase asks of you.
import { useState } from "react";
import type { SaleNode, StepAction } from "../../engine/types.js";
import { canAttachTo, containerSize, effectiveCard, walkSale } from "../../game/validate.js";
import type { CardInst, OfferView, Pending, PlayerView } from "../../game/types.js";
import { catalog, HAS_CHOICE, hasUnveilChoices, nameOf as cardNameOf, type Lang } from "../shared.js";
import { setLabel } from "../../i18n.js";
import { useT, type T } from "../i18n.js";
import { Card, Carousel } from "./cards.js";
import { nameOf, nameOfCard, resultsIn, statusOf, type Overlay, type SaleDraft, type Send } from "./Table.js";

export function Center({ view, send, lang, sale, setOverlay }: { view: PlayerView; send: Send; lang: Lang; sale: SaleDraft; setOverlay: (o: Overlay) => void }) {
  const pending = view.mine.pending[0];
  // keyed by the question, so a pick made on one screen never carries over to the next
  if (pending) return <PendingPrompt key={pending.id} view={view} send={send} lang={lang} q={pending} />;
  if (view.spectating && (view.phase === "draw" || view.phase === "sell" || view.phase === "actions")) return <Watching view={view} />;
  switch (view.phase) {
    case "draw": return <DrawTray view={view} lang={lang} sale={sale} />;
    case "trade": return <TradePanel view={view} send={send} lang={lang} setOverlay={setOverlay} />;
    case "sell": return <SaleBuilder view={view} lang={lang} sale={sale} />;
    case "actions": return <ActionsPanel view={view} send={send} lang={lang} />;
    case "results": return <Leaderboard view={view} setOverlay={setOverlay} />;
    case "finished": return <FinalStandings view={view} setOverlay={setOverlay} />;
    default: return null;
  }
}

// ---------------- watching ----------------

/** What the players are doing, for a spectator (their hidden cards are in the Backstage below). */
function Watching({ view }: { view: PlayerView }) {
  const { t } = useT();
  return (
    <div className="panel-body">
      <h3>{view.phase === "draw" ? t("The players are placing their new cards", "Les joueurs placent leurs nouvelles cartes")
        : view.phase === "actions" ? t(`Step 2 · Priority +${view.actionLevel} actions`, `Étape 2 · actions de Priorité +${view.actionLevel}`)
        : t("The players are choosing their sales", "Les joueurs préparent leurs ventes")}</h3>
      <div className="watch-list">
        {view.players.map((p) => {
          const st = statusOf(view, p, t);
          return <span key={p.seat} className={st.ready ? "on" : ""}><b>{p.name}</b> {st.text}{st.ready ? " ✓" : ""}</span>;
        })}
      </div>
      <p className="panel-text small">{t("Their hidden choices are shown below as they make them.", "Leurs choix cachés s'affichent en dessous au fur et à mesure.")}</p>
    </div>
  );
}

/** A spectator's view of everything the players hide: reserves, new cards, sales being built. */
export function Backstage({ view, lang }: { view: PlayerView; lang: Lang }) {
  const { t, n } = useT();
  const row = (label: string, cards: CardInst[], mark?: (c: CardInst) => boolean) => (
    <div className="bs-row">
      <span className="bs-label">{label}</span>
      {cards.length
        ? <Carousel gap={4} align="start" label={label}>{cards.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={36} selected={mark?.(c)} />)}</Carousel>
        : <span className="quiet small">—</span>}
    </div>
  );
  return (
    <div className="backstage">
      <span className="vitrine-label">{t("Backstage · only you see this", "Coulisses · vous seul voyez ceci")}</span>
      <div className="bs-cols">
        {(view.everyone ?? []).map((p) => {
          const toReserve = new Set(p.pendingReserve ?? []);
          const selling = walkSale(p.sale).map((w) => ({ uid: w.node.uid, card: w.node.card }));
          return (
            <div key={p.seat} className="bs-col">
              <span className="bs-name">{p.name} <b>{n(p.gold)}</b></span>
              {row(t("Reserve", "Réserve"), p.reserve)}
              {view.phase === "draw" && p.drawn.length > 0 && row(p.placed ? t("Drawn (lit: to reserve)", "Pioché (en surbrillance : réserve)") : t("Drawn", "Pioché"), p.drawn, (c) => p.placed && toReserve.has(c.uid))}
              {view.phase === "sell" && row(p.locked ? t("Sale ✓", "Vente ✓") : t("Sale", "Vente"), selling)}
              {view.phase === "trade" && p.pending.length > 0 && <span className="quiet small">{t("Answering a card…", "Répond à une carte…")}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- draw ----------------

function DrawTray({ view, lang, sale }: { view: PlayerView; lang: Lang; sale: SaleDraft }) {
  const { t } = useT();
  const m = view.mine;
  const free = 4 - m.reserve.length;
  if (!m.drawn.length) return (
    <div className="panel-body">
      <h3>{t("Nothing to draw", "Rien à piocher")}</h3>
      <p className="panel-text">{m.reserve.length + m.display.length >= 9 ? t("You already hold 9 or more artefacts.", "Vous avez déjà 9 artéfacts ou plus.") : t("No new artefacts for you this turn.", "Pas de nouvel artéfact pour vous ce tour-ci.")} {t("Click Ready when you're set.", "Cliquez sur Prêt quand vous êtes prêt.")}</p>
    </div>
  );
  const n = m.drawn.length;
  const w = 90; // drawn cards are always this size; the row scrolls when they don't all fit
  return (
    <div className="panel-body">
      <h3>{t(`You drew ${n} artefact${n > 1 ? "s" : ""}`, `Vous avez pioché ${n} artéfact${n > 1 ? "s" : ""}`)}</h3>
      <Carousel gap={10} label={t("drawn cards", "cartes piochées")}>
        {m.drawn.map((c) => {
          const hidden = sale.hide.includes(c.uid);
          const full = !hidden && sale.hide.length >= free;
          return (
            <div key={c.uid} className="drawn-card">
              <Card id={c.card} uid={c.uid} lang={lang} w={w} selected={hidden} onClick={m.placed || full ? undefined : () => sale.toggleHide(c.uid, free)} />
              <button className={`flip ${hidden ? "on" : ""}`} disabled={m.placed || full} onClick={() => sale.toggleHide(c.uid, free)}>{hidden ? t("Reserve", "Réserve") : t("Display", "Vitrine")}</button>
            </div>
          );
        })}
      </Carousel>
      <p className="panel-text">{t(`Click a card to hide it in your reserve (${sale.hide.length} of ${free} free spot${free === 1 ? "" : "s"} used); the rest go on display. Everyone's new cards appear at once.`,
        `Cliquez sur une carte pour la cacher dans votre réserve (${sale.hide.length} place${sale.hide.length > 1 ? "s" : ""} utilisée${sale.hide.length > 1 ? "s" : ""} sur ${free}) ; les autres vont en vitrine. Les nouvelles cartes de tous apparaissent en même temps.`)}</p>
    </div>
  );
}

// ---------------- answering a card ----------------

function PendingPrompt({ view, send, lang, q }: { view: PlayerView; send: Send; lang: Lang; q: Pending }) {
  const { t } = useT();
  const src = nameOfCard(q.source, lang);
  const m = view.mine;
  const [pick, setPick] = useState<string[]>([]);
  const toggle = (uid: string, max: number) => setPick((p) => (p.includes(uid) ? p.filter((u) => u !== uid) : p.length < max ? [...p, uid] : p));
  const row = (cards: CardInst[], max: number) => (
    <Carousel gap={8} label={t("cards", "cartes")}>
      {cards.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={70} selected={pick.includes(c.uid)} onClick={() => toggle(c.uid, max)} />)}
    </Carousel>
  );
  switch (q.kind) {
    case "place": {
      const free = 4 - m.reserve.length;
      return (
        <div className="panel-body">
          <h3>{t(`${src}: place ${q.cards.length > 1 ? "your new cards" : "your new card"}`, `${src} : placez ${q.cards.length > 1 ? "vos nouvelles cartes" : "votre nouvelle carte"}`)}</h3>
          {row(q.cards, free)}
          <p className="panel-text">{t(`Click the ones to hide in your reserve (${pick.length} of ${free} free). The rest go on display.`, `Cliquez sur celles à cacher dans votre réserve (${pick.length} sur ${free} place${free > 1 ? "s" : ""} libre${free > 1 ? "s" : ""}). Les autres vont en vitrine.`)}</p>
          <button className="btn primary" onClick={() => send({ type: "resolve", id: q.id, reserve: pick })}>{t("Place them", "Les placer")}</button>
        </div>
      );
    }
    case "keepOne":
      return (
        <div className="panel-body">
          <h3>{t(`${src}: keep one`, `${src} : gardez-en un`)}</h3>
          {row(q.cards, 1)}
          <p className="panel-text">{t("The one you keep goes on your display; the others are destroyed.", "Celui que vous gardez va dans votre vitrine ; les autres sont détruits.")}</p>
          <button className="btn primary" disabled={pick.length !== 1} onClick={() => send({ type: "resolve", id: q.id, uid: pick[0] })}>{t("Keep it", "Le garder")}</button>
        </div>
      );
    case "revealOne":
      return (
        <div className="panel-body">
          <h3>{t(`${nameOf(view, q.by)}'s ${src}`, `${src} de ${nameOf(view, q.by)}`)}</h3>
          <p className="panel-text">{m.reserve.length
            ? t("Choose one artefact from your reserve to reveal. (Revealing one with its own Reveal button counts too.)", "Choisissez un artéfact de votre réserve à révéler. (En révéler un avec son bouton Révéler compte aussi.)")
            : t("Your reserve is empty: there's nothing to reveal.", "Votre réserve est vide : rien à révéler.")}</p>
          {row(m.reserve, 1)}
          <button className="btn primary" disabled={pick.length !== 1} onClick={() => send({ type: "resolve", id: q.id, uid: pick[0] })}>{t("Reveal it", "Le révéler")}</button>
        </div>
      );
    case "search":
      return (
        <div className="panel-body">
          <h3>{t(`${src}: pick an artefact from the deck`, `${src} : prenez un artéfact dans la pioche`)}</h3>
          <p className="panel-text">{t(`The deck has these artefacts from the ${setLabel(q.set, "en")} Set. The one you pick is drawn, then the deck is shuffled.`, `La pioche contient ces artéfacts de la collection ${setLabel(q.set, "fr")}. Celui que vous choisissez est pioché, puis la pioche est mélangée.`)}</p>
          {row(q.options.map((id) => ({ uid: id, card: id })), 1)}
          <button className="btn primary" disabled={pick.length !== 1} onClick={() => send({ type: "resolve", id: q.id, card: pick[0] })}>{t("Draw it", "Le piocher")}</button>
        </div>
      );
    case "destroy":
      return (
        <div className="panel-body">
          <h3>{t(`${src}: destroy ${q.count}`, `${src} : détruisez-en ${q.count}`)}</h3>
          <p className="panel-text">{t(`The draw phase is over: choose ${q.count} artefacts from your hand to destroy.`, `La phase de pioche est terminée : choisissez ${q.count} artéfacts de votre main à détruire.`)}</p>
          {row([...m.reserve, ...m.display], q.count)}
          <button className="btn primary" disabled={pick.length !== q.count} onClick={() => send({ type: "resolve", id: q.id, uids: pick })}>{t("Destroy them", "Les détruire")}</button>
        </div>
      );
  }
}

// ---------------- Sell phase, Step 2: priority actions ----------------

/** Step 2: your priority actions at the priority being resolved, one card at a time, in the order you choose. */
function ActionsPanel({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const { t } = useT();
  const res = resultsIn(view, lang);
  const mine = res?.players.find((p) => p.id === view.me);
  const open = (mine?.actions ?? []).filter((x) => !x.done && x.priority === view.actionLevel);
  const waiting = view.players.filter((p) => p.seat !== view.me && (res?.players.find((x) => x.id === p.seat)?.actions ?? []).some((x) => !x.done && x.priority === view.actionLevel)).map((p) => p.name);
  return (
    <div className="panel-body actions">
      <h3>{t(`Step 2 · Priority +${view.actionLevel ?? ""}`, `Étape 2 · Priorité +${view.actionLevel ?? ""}`)}</h3>
      {open.length === 0
        ? <p className="panel-text">{t("Nothing for you to do at this priority.", "Rien à faire pour vous à cette priorité.")} {waiting.length ? t(`Waiting for ${waiting.join(", ")}.`, `En attente de ${waiting.join(", ")}.`) : ""}</p>
        : <>
            {open.length > 1 && <p className="panel-text small">{t("These happen at the same moment: do them in the order you want.", "Elles ont lieu au même moment : faites-les dans l'ordre que vous voulez.")}</p>}
            {open.map((x) => <ActionTask key={x.key} view={view} send={send} lang={lang} task={x} />)}
            {waiting.length > 0 && <p className="panel-text small">{t(`Also waiting for ${waiting.join(", ")}.`, `En attente aussi de ${waiting.join(", ")}.`)}</p>}
          </>}
    </div>
  );
}

function ActionTask({ view, send, lang, task }: { view: PlayerView; send: Send; lang: Lang; task: StepAction }) {
  const { t, n } = useT();
  const [pick, setPick] = useState<string[]>([]);
  const mySale = view.sales?.[view.me] ?? [];
  const res = resultsIn(view, lang)?.players.find((p) => p.id === view.me);
  const gone = new Set((res?.destroyed ?? []).filter((d) => d.from === "sale").map((d) => d.uid));
  const sold = walkSale(mySale).map((w) => ({ uid: w.node.uid, card: effectiveCard(w.node, mySale, catalog).id }));
  // an Eye of Ra is answered before anything is destroyed; later priorities only see what's still on sale
  const onSale = task.kind === "eye" ? sold : sold.filter((c) => !gone.has(c.uid));
  const soldUids = new Set(sold.map((c) => c.uid));
  const handNow = [...view.mine.reserve, ...view.mine.display].filter((c) => !soldUids.has(c.uid));
  const bowlPicks = new Set(Object.entries(view.mine.actions ?? {}).filter(([k]) => res?.actions.some((a) => a.key === k && a.kind === "bowl")).flatMap(([, v]) => (Array.isArray(v) ? v : [])) as string[]);
  const usedByEyes = new Set(Object.entries(view.mine.actions ?? {}).filter(([k]) => k.startsWith("eye:")).map(([, v]) => v as string));
  const toggle = (uid: string, max: number) => setPick((p) => (p.includes(uid) ? p.filter((u) => u !== uid) : max === 1 ? [uid] : p.length < max ? [...p, uid] : p));
  const row = (cards: CardInst[], max: number) => (
    <Carousel gap={8} label={t("cards", "cartes")}>
      {cards.map((c) => <Card key={c.uid} id={c.card} uid={c.uid} lang={lang} w={62} selected={pick.includes(c.uid)} onClick={() => toggle(c.uid, max)} />)}
    </Carousel>
  );
  const card = cardNameOf(task.card, lang);
  const owner = task.owner === view.me ? "" : t(` (${nameOf(view, task.owner)})`, ` (${nameOf(view, task.owner)})`);
  const go = (answer: unknown) => { send({ type: "act", key: task.key, answer }); setPick([]); };
  const base = (id: string) => catalog.get(id)?.baseValue ?? 0;
  switch (task.kind) {
    case "eye": {
      const options = onSale.filter((c) => !usedByEyes.has(c.uid));
      const chosen = options.find((c) => c.uid === pick[0]);
      if (!options.length) return (
        <div className="task">
          <b>{card}{owner}</b> <span className="quiet small">{t("Another Eye of Ra already destroyed your last artefact on sale.", "Un autre Œil de Râ a déjà détruit votre dernier artéfact en vente.")}</span>
          <button className="btn primary small" onClick={() => go(null)}>{t("OK", "OK")}</button>
        </div>
      );
      return (
        <div className="task">
          <b>{card}{owner}</b> <span className="quiet small">{t("Destroy one of the artefacts you're selling: it no longer counts as sold, and you gain double its base value.", "Détruisez un des artéfacts que vous vendez : il ne compte plus comme vendu, et vous gagnez le double de sa valeur de base.")}</span>
          <div className="task-row">{row(options, 1)}<button className="btn primary small" disabled={!chosen} onClick={() => go(pick[0])}>{chosen ? t(`Destroy it (+${n(2 * base(chosen.card))} gold)`, `Le détruire (+${n(2 * base(chosen.card))} or)`) : t("Destroy it", "Le détruire")}</button></div>
        </div>
      );
    }
    case "torch": {
      const drew = new Set(view.mine.torchDrawn?.[task.uid] ?? []);
      const options = handNow.filter((c) => drew.has(c.uid));
      return (
        <div className="task">
          <b>{card}</b> <span className="quiet small">{t("It drew these: destroy any of them, +40 each. The rest stay in your hand.", "Elle a pioché ceux-ci : détruisez-en autant que vous voulez, +40 chacun. Les autres restent dans votre main.")}</span>
          <div className="task-row">{row(options, 3)}<button className="btn primary small" onClick={() => go(pick)}>{pick.length ? t(`Destroy ${pick.length} (+${40 * pick.length})`, `En détruire ${pick.length} (+${40 * pick.length})`) : t("Keep them all", "Tous les garder")}</button></div>
        </div>
      );
    }
    case "bowl": {
      const options = handNow.filter((c) => !bowlPicks.has(c.uid));
      const same = pick.length === 2 && catalog.get(options.find((c) => c.uid === pick[0])!.card)?.set === catalog.get(options.find((c) => c.uid === pick[1])!.card)?.set;
      return (
        <div className="task">
          <b>{card}</b> <span className="quiet small">{t("You can destroy up to 2 artefacts from your hand: +30 each, and ×2 if both are from the same Set.", "Vous pouvez détruire jusqu'à 2 artéfacts de votre main : +30 chacun, et ×2 s'ils sont de la même collection.")}</span>
          <div className="task-row">{row(options, 2)}<button className="btn primary small" onClick={() => go(pick)}>{pick.length ? t(`Destroy ${pick.length}${same ? " (same Set: ×2)" : ""}`, `En détruire ${pick.length}${same ? " (même collection : ×2)" : ""}`) : t("Don't use it", "Ne pas l'utiliser")}</button></div>
        </div>
      );
    }
    case "beads": {
      const options = handNow.filter((c) => !bowlPicks.has(c.uid));
      const chosen = options.find((c) => c.uid === pick[0]);
      return (
        <div className="task">
          <b>{card}</b> <span className="quiet small">{t("Choose an artefact from your hand to shuffle back into the deck; the artefact the Beads are attached to gains its base value.", "Choisissez un artéfact de votre main à remettre dans la pioche ; l'artéfact auquel le Chapelet est attaché gagne sa valeur de base.")}</span>
          <div className="task-row">{row(options, 1)}<button className="btn primary small" disabled={!chosen} onClick={() => go(pick[0])}>{chosen ? t(`Shuffle it back (+${base(chosen.card)})`, `Le remettre (+${base(chosen.card)})`) : t("Shuffle it back", "Le remettre")}</button></div>
        </div>
      );
    }
    case "yinyang":
      return (
        <div className="task">
          <b>{card}</b> <span className="quiet small">{t("You can choose 2 artefacts you are selling: their base values are swapped.", "Vous pouvez choisir 2 artéfacts que vous vendez : leurs valeurs de base sont échangées.")}</span>
          <div className="task-row">{row(onSale, 2)}<button className="btn primary small" disabled={pick.length === 1} onClick={() => go(pick.length === 2 ? pick : null)}>{pick.length === 2 ? t("Swap them", "Les échanger") : t("Don't swap", "Ne rien échanger")}</button></div>
        </div>
      );
    case "pearls":
      return (
        <div className="task">
          <b>{card}</b> <span className="quiet small">{t("Choose the artefact that gets +10 (+10 again if it's Egyptian). It can be the Pearls.", "Choisissez l'artéfact qui gagne +10 (+10 encore s'il est égyptien). Ce peut être les Perles.")}</span>
          <div className="task-row">{row(onSale, 1)}<button className="btn primary small" disabled={pick.length !== 1} onClick={() => go(pick[0])}>{t("Give it +10", "Lui donner +10")}</button></div>
        </div>
      );
  }
}

// ---------------- trading ----------------

/** "Necklace of Quetzalcoatl, 1 face-down card and 50 gold" */
export function describeSide(display: string[] | CardInst[], faceDown: number, gold: number, lang: Lang, cardOf: (uid: string) => string | undefined) {
  const names = (display as (string | CardInst)[]).map((x) => (typeof x === "string" ? cardOf(x) : x.card)).filter(Boolean).map((id) => cardNameOf(id!, lang));
  const fr = lang === "fr";
  const parts = [...names, faceDown ? (fr ? `${faceDown} carte${faceDown > 1 ? "s" : ""} face cachée` : `${faceDown} face-down card${faceDown > 1 ? "s" : ""}`) : "", gold ? (fr ? `${gold} or` : `${gold} gold`) : ""].filter(Boolean);
  return parts.length ? parts.join(", ") : fr ? "rien" : "nothing";
}

export function cardOfFor(view: PlayerView) {
  const all = [...view.players.flatMap((p) => p.display), ...view.mine.reserve, ...view.mine.display];
  return (uid: string) => all.find((c) => c.uid === uid)?.card;
}

function TradePanel({ view, send, lang, setOverlay }: { view: PlayerView; send: Send; lang: Lang; setOverlay: (o: Overlay) => void }) {
  const { t } = useT();
  const cardOf = cardOfFor(view);
  const open = view.offers.filter((o) => o.status === "open");
  const incoming = open.filter((o) => o.to === view.me);
  const outgoing = open.filter((o) => o.from === view.me);
  const between = view.spectating ? open : [];
  // spectators know which face-down cards are offered
  const hiddenCard = (uid: string) => view.everyone?.flatMap((p) => p.reserve).find((c) => c.uid === uid)?.card;
  const closed = view.offers.filter((o) => o.status !== "open").slice(-2).reverse();
  const recent = view.trades.filter((t) => t.turn === view.turn).slice(-2).reverse();
  const forWord = t("for", "contre");
  // spectators get the face-down cards by name: "Golden Chest (face down), 20 gold"
  const giveSide = (o: OfferView) => {
    if (!view.spectating || !o.give.reserve.length) return describeSide(o.give.display, o.give.reserveCount, o.give.gold, lang, cardOf);
    const hidden = o.give.reserve.map((u) => `${cardNameOf(hiddenCard(u) ?? "", lang)} (${t("face down", "face cachée")})`);
    const rest = describeSide(o.give.display, 0, o.give.gold, lang, cardOf);
    return [...(o.give.display.length || o.give.gold ? [rest] : []), ...hidden].join(", ");
  };
  const summary = (o: OfferView) => `${giveSide(o)} ${forWord} ${describeSide(o.ask.display, 0, o.ask.gold, lang, cardOf)}`;
  const reason = (o: OfferView) => (lang === "fr" ? o.reasonFr ?? o.reason : o.reason);
  const status = (st: OfferView["status"]) => t(st, ({ open: "ouverte", accepted: "acceptée", declined: "refusée", cancelled: "annulée", void: "annulée" } as Record<string, string>)[st] ?? st);
  return (
    <div className="panel-body trade">
      <h3>{t("Trading", "Échanges")}</h3>
      <p className="panel-text">{view.spectating
        ? t("Every offer shows here as it's made, face-down cards included. Click a cabinet to see a player's display.", "Chaque offre s'affiche ici dès qu'elle est faite, cartes face cachée comprises. Cliquez sur une vitrine pour la voir.")
        : t("Click a player's cabinet to see their display and propose a trade. Hover any card to read it. Click a reserve card to reveal it.", "Cliquez sur la vitrine d'un joueur pour la voir et lui proposer un échange. Survolez une carte pour la lire. Cliquez sur une carte de votre réserve pour la révéler.")}</p>
      <div className="feed">
        {between.map((o) => (
          <div key={o.id} className="feed-row">
            <span><b>{nameOf(view, o.from)}</b> → <b>{nameOf(view, o.to)}</b>{t(":", " :")} {summary(o)} · {t("waiting", "en attente")}</span>
          </div>
        ))}
        {incoming.map((o) => (
          <div key={o.id} className="feed-row incoming">
            <span><b>{nameOf(view, o.from)}</b> {t("offers", "propose")} {summary(o)}</span>
            <button className="btn small primary" onClick={() => setOverlay({ kind: "offer", id: o.id })}>{t("Look", "Voir")}</button>
          </div>
        ))}
        {outgoing.map((o) => (
          <div key={o.id} className="feed-row">
            <span>{t("You", "Vous")} → <b>{nameOf(view, o.to)}</b>{t(":", " :")} {summary(o)} · {t("waiting", "en attente")}</span>
            <button className="btn small" onClick={() => send({ type: "cancelOffer", id: o.id })}>{t("Cancel", "Annuler")}</button>
          </div>
        ))}
        {recent.map((tr) => (
          <div key={`t${tr.n}`} className="feed-row done">
            <span><b>{nameOf(view, tr.a)}</b> ⇄ <b>{nameOf(view, tr.b)}</b>{t(":", " :")} {describeSide(tr.aGave.display, tr.aGave.faceDown, tr.aGave.gold, lang, cardOf)} {forWord} {describeSide(tr.bGave.display, tr.bGave.faceDown, tr.bGave.gold, lang, cardOf)}{tr.first ? t(` · first trade, +${tr.commission} each`, ` · premier échange, +${tr.commission} chacun`) : ""}</span>
          </div>
        ))}
        {closed.map((o) => (
          <div key={o.id} className="feed-row quiet">
            <span>{o.from === view.me ? t(`Your offer to ${nameOf(view, o.to)}`, `Votre offre à ${nameOf(view, o.to)}`) : view.spectating ? t(`${nameOf(view, o.from)}'s offer to ${nameOf(view, o.to)}`, `L'offre de ${nameOf(view, o.from)} à ${nameOf(view, o.to)}`) : t(`${nameOf(view, o.from)}'s offer`, `L'offre de ${nameOf(view, o.from)}`)}{t(":", " :")} {o.status === "void" ? t(`cancelled, ${reason(o)}`, `annulée, ${reason(o)}`) : reason(o) ?? status(o.status)}</span>
          </div>
        ))}
        {!incoming.length && !outgoing.length && !between.length && !recent.length && !closed.length && <p className="panel-text">{t("No offers yet.", "Aucune offre pour l'instant.")}</p>}
      </div>
    </div>
  );
}

// ---------------- selling ----------------

function SaleBuilder({ view, lang, sale }: { view: PlayerView; lang: Lang; sale: SaleDraft }) {
  const { t } = useT();
  const m = view.mine;
  const locked = m.locked;
  const [menu, setMenu] = useState<string | null>(null);
  const hand: CardInst[] = [...m.reserve, ...m.display];
  const free = hand.filter((c) => !sale.selected.has(c.uid));
  const groups = [...new Set(sale.sale.map((n) => effectiveCard(n, sale.sale, catalog).set))];
  const confirmed = view.players.filter((p) => p.seat !== view.me && p.locked).map((p) => p.name);
  const waiting = view.players.filter((p) => p.seat !== view.me && !p.locked).map((p) => p.name);

  const Lot = ({ node, depth = 0, inWagon = false }: { node: SaleNode; depth?: number; inWagon?: boolean }) => {
    const card = effectiveCard(node, sale.sale, catalog);
    const printed = catalog.get(node.card)!;
    const room = containerSize(card) - (node.stored?.length ?? 0);
    const storable = free.filter((c) => containerSize(catalog.get(c.card)!) === 0); // a container can't store a container
    // 1 attachment at most; an artefact in an Imperial War Wagon is Feudal Japan too
    const attachable = (node.attached?.length ?? 0) > 0 ? [] : free.filter((c) => canAttachTo(catalog.get(c.card)!, card, inWagon ? ["Feudal Japan"] : []));
    const isForgery = printed.id === "convincing_forgery";
    const isOpen = menu === node.uid;
    const pick = (label: string, list: CardInst[], f: (c: CardInst) => void) =>
      list.length > 0 && (
        <div className="menu-group">
          <span>{label}</span>
          {list.map((c) => <button key={c.uid} onClick={() => { f(c); setMenu(null); }}>{cardNameOf(c.card, lang)}</button>)}
        </div>
      );
    return (
      <div className={`lot ${depth ? "nested" : ""}`}>
        <div className="lot-main">
          <Card id={card.id} uid={node.uid} lang={lang} w={depth ? 44 : 58} tag={isForgery ? (node.copies ? t("copy", "copie") : t("copies?", "copie ?")) : undefined}
            onClick={locked ? undefined : () => setMenu(isOpen ? null : node.uid)} />
          {isOpen && !locked && (
            <div className="menu" onMouseLeave={() => setMenu(null)}>
              {room > 0 && pick(t(`Store inside (${room} free)`, `Stocker dedans (${room} place${room > 1 ? "s" : ""})`), storable, (c) => sale.update(node.uid, (n) => ({ ...n, stored: [...(n.stored ?? []), { uid: c.uid, card: c.card }] })))}
              {pick(t("Attach", "Attacher"), attachable, (c) => sale.update(node.uid, (n) => ({ ...n, attached: [...(n.attached ?? []), { uid: c.uid, card: c.card }] })))}
              <button className="take-back" onClick={() => { sale.remove(node.uid); setMenu(null); }}>{t("Take it out of the sale", "Le retirer de la vente")}</button>
            </div>
          )}
        </div>
        {(node.attached?.length ?? 0) > 0 && <div className="tucked"><span>{t("attached", "attaché")}</span>{node.attached!.map((n) => <Lot key={n.uid} node={n} depth={depth + 1} />)}</div>}
        {(node.stored?.length ?? 0) > 0 && <div className="tucked"><span>{t("inside", "dedans")}</span>{node.stored!.map((n) => <Lot key={n.uid} node={n} depth={depth + 1} inWagon={card.id === "imperial_war_wagon"} />)}</div>}
      </div>
    );
  };

  return (
    <div className="panel-body sell">
      <h3>{locked ? t("Sale confirmed", "Vente confirmée") : t("Step 1 · Choose your sale", "Étape 1 · Choisissez votre vente")}{groups.length > 0 && <span className="panel-sub"> · {groups.map((g) => setLabel(g, lang)).join(" + ")}</span>}</h3>
      {sale.sale.length === 0
        ? <p className="panel-text">{t("Click cards in your reserve or display to add them. Nobody sees your choice until everyone has confirmed. At most 2 Sets.", "Cliquez sur des cartes de votre réserve ou de votre vitrine pour les ajouter. Personne ne voit votre choix avant que tout le monde ait confirmé. 2 collections au maximum.")}</p>
        : <div className="lots">{sale.sale.map((n) => <Lot key={n.uid} node={n} />)}</div>}
      {!locked && sale.sale.length > 0 && <p className="panel-text small">{t("Click a card in your sale to store or attach cards, or take it out. Priority actions (Priority +X) are chosen in Step 2, once every sale is flipped.", "Cliquez sur une carte de votre vente pour y stocker ou y attacher des cartes, ou la retirer. Les actions prioritaires (Priorité +X) se choisissent à l'étape 2, une fois toutes les ventes retournées.")}</p>}
      {sale.problems.length > 0 && <p className="problem">{sale.problems[0]}</p>}
      <p className="panel-text small">{t(`Confirmed: ${confirmed.join(", ") || "nobody yet"} · waiting for ${waiting.join(", ") || "nobody"}. All sales turn over together.`, `Confirmé : ${confirmed.join(", ") || "personne pour l'instant"} · en attente de ${waiting.join(", ") || "personne"}. Toutes les ventes sont révélées ensemble.`)}</p>
    </div>
  );
}

// ---------------- results ----------------

function Leaderboard({ view, setOverlay }: { view: PlayerView; setOverlay: (o: Overlay) => void }) {
  const { t, lang, n } = useT();
  const res = resultsIn(view, lang);
  if (!res) return <div className="panel-body"><h3>{t("Working out the sales…", "Calcul des ventes…")}</h3></div>;
  const rows = view.players
    .map((p) => { const pr = res.players.find((x) => x.id === p.seat); return { p, gain: pr?.total ?? 0, total: p.gold + (pr?.total ?? 0) }; })
    .sort((a, b) => b.total - a.total);
  const mine = res.players.find((x) => x.id === view.me);
  const mySale = view.sales?.[view.me] ?? [];
  const needsMe = !!mine && (mine.manual.length > 0 || mine.prompts.length > 0 || walkSale(mySale).some((w) => HAS_CHOICE.has(effectiveCard(w.node, mySale, catalog).id))
    || hasUnveilChoices(view.players.map((p) => ({ sale: view.sales?.[p.seat] ?? [] })), mySale, mine.units, new Set(res.players.flatMap((x) => x.destroyed.filter((d) => d.from === "sale").map((d) => d.uid)))));
  return (
    <div className="panel-body">
      <h3>{t(`Steps 3 and 4 · the sale · turn ${view.turn}`, `Étapes 3 et 4 · la vente · tour ${view.turn}`)}</h3>
      <div className="board-rows">
        {rows.map((r, i) => (
          <button key={r.p.seat} className={`board-row ${r.p.seat === view.me ? "me" : ""}`} onClick={() => setOverlay({ kind: "details", seat: r.p.seat })}>
            <span className="rank">{i + 1}</span>
            <span className="who">{r.p.name}{r.p.seat === view.me ? t(" (you)", " (vous)") : ""}</span>
            <span className="gain">+{n(r.gain)}</span>
            <span className="total">{n(r.total)}</span>
            <span className={`tick ${statusOf(view, r.p, t).ready ? "on" : ""}`}>{statusOf(view, r.p, t).ready ? "✓" : ""}</span>
          </button>
        ))}
      </div>
      {needsMe
        ? <button className="btn primary small" onClick={() => setOverlay({ kind: "details", seat: view.me })}>{t("Your sale needs answers", "Votre vente attend vos réponses")}</button>
        : <p className="panel-text small">{t("Click a player for every card's value and where it came from.", "Cliquez sur un joueur pour voir la valeur de chaque carte et d'où elle vient.")}</p>}
    </div>
  );
}

function FinalStandings({ view, setOverlay }: { view: PlayerView; setOverlay: (o: Overlay) => void }) {
  const { t, n } = useT();
  const rows = [...view.players].sort((a, b) => b.gold - a.gold);
  return (
    <div className="panel-body">
      <h3>{t("Final standings", "Classement final")}</h3>
      <div className="board-rows">
        {rows.map((p, i) => (
          <div key={p.seat} className={`board-row ${p.seat === view.me ? "me" : ""}`}>
            <span className="rank">{i + 1}</span><span className="who">{p.name}</span><span className="gain" /><span className="total">{n(p.gold)}</span><span className="tick on">{view.winners.includes(p.seat) ? "★" : ""}</span>
          </div>
        ))}
      </div>
      <button className="btn small" onClick={() => setOverlay({ kind: "ledger" })}>{t("Game record", "Historique de la partie")}</button>
    </div>
  );
}

