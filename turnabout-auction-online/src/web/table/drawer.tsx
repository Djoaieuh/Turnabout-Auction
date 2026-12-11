// The side drawer: the log with chat, and the manual tools for card effects the app doesn't handle.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ManualTool, PlayerView } from "../../game/types.js";
import { nameOf, type Lang } from "../shared.js";
import { useT } from "../i18n.js";
import type { Send } from "./Table.js";

export function Log({ view, send }: { view: PlayerView; send: Send }) {
  const { t, lang } = useT();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [view.log.length]);
  return (
    <section className="log">
      <h3>{t("Log and chat", "Journal et chat")}</h3>
      <div className="log-list">
        {view.log.slice(-300).map((e) => (
          <div key={e.n} className={`entry ${e.kind}`}>{e.kind !== "chat" && <span className="t">{t("T", "T")}{e.turn}</span>}{lang === "fr" ? e.fr ?? e.text : e.text}</div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ type: "chat", text }); setText(""); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Message the table", "Écrire à la table")} aria-label={t("Chat message", "Message du chat")} />
      </form>
    </section>
  );
}

type ToolKind = "gold" | "giveGold" | "giveUp" | "giveDown" | "toDisplay" | "toReserve" | "destroy" | "drawReserve" | "drawDisplay" | "fromDiscard";
const TOOLS: { k: ToolKind; label: [string, string] }[] = [
  { k: "gold", label: ["Take gold from the bank, or pay it", "Prendre de l'or à la banque, ou la payer"] },
  { k: "giveGold", label: ["Give gold to a player", "Donner de l'or à un joueur"] },
  { k: "giveUp", label: ["Give a card, face up", "Donner une carte, face visible"] },
  { k: "giveDown", label: ["Give a card, face down", "Donner une carte, face cachée"] },
  { k: "destroy", label: ["Destroy a card from my hand", "Détruire une carte de ma main"] },
  { k: "drawReserve", label: ["Draw an extra card into my reserve", "Piocher une carte de plus dans ma réserve"] },
  { k: "drawDisplay", label: ["Draw an extra card onto my display", "Piocher une carte de plus dans ma vitrine"] },
  { k: "toDisplay", label: ["Move a card to my display", "Mettre une carte dans ma vitrine"] },
  { k: "toReserve", label: ["Move a card to my reserve", "Mettre une carte dans ma réserve"] },
  { k: "fromDiscard", label: ["Take a card from the discard pile", "Reprendre une carte de la défausse"] },
];

export function Tools({ view, send, lang }: { view: PlayerView; send: Send; lang: Lang }) {
  const { t } = useT();
  const [k, setK] = useState<ToolKind>("gold");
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
      <h3>{t("Tools", "Outils")}</h3>
      <p className="quiet small">{t("For card effects the app doesn't handle yet. Trades go through the cabinets, not here. Every use goes in the log with your reason.", "Pour les effets de cartes que l'app ne gère pas encore. Les échanges se font depuis les vitrines, pas ici. Chaque utilisation est notée dans le journal avec votre raison.")}</p>
      <select value={k} onChange={(e) => { setK(e.target.value as ToolKind); setUid(""); }} aria-label={t("Tool", "Outil")}>
        {TOOLS.map((x) => <option key={x.k} value={x.k}>{t(...x.label)}</option>)}
      </select>
      {needsCard && (
        <select value={uid} onChange={(e) => setUid(e.target.value)} aria-label={t("Card", "Carte")}>
          <option value="">{t("Which card?", "Quelle carte ?")}</option>
          {cardsFor.map((c) => <option key={c.uid} value={c.uid}>{nameOf(c.card, lang)}{me.reserve.includes(c) ? t(" (reserve)", " (réserve)") : ""}</option>)}
        </select>
      )}
      {k === "fromDiscard" && (
        <select value={uid} onChange={(e) => setUid(e.target.value)} aria-label={t("Card", "Carte")}>
          <option value="">{t("Which card?", "Quelle carte ?")}</option>
          {[...view.discard].reverse().map((c) => <option key={c.uid} value={c.uid}>{nameOf(c.card, lang)}</option>)}
        </select>
      )}
      {needsPlayer && (
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label={t("Player", "Joueur")}>
          <option value="">{t("To whom?", "À qui ?")}</option>
          {others.map((p) => <option key={p.seat} value={p.seat}>{p.name}</option>)}
        </select>
      )}
      {needsAmount && <label className="stack">{k === "gold" ? t("Gold (negative pays the bank)", "Or (négatif : vous payez la banque)") : t("Gold", "Or")}<input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} /></label>}
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t(`Why? e.g. ${nameOf("dionysuss_wine_cup", "en")}`, `Pourquoi ? ex. : ${nameOf("dionysuss_wine_cup", "fr")}`)} aria-label={t("Reason", "Raison")} />
      <button className="btn primary" disabled={!reason.trim() || (needsCard && !uid) || (needsPlayer && !to) || (k === "fromDiscard" && !uid)}
        onClick={() => { send({ type: "manual", tool, reason }); setReason(""); setUid(""); }}>
        {t(...TOOLS.find((x) => x.k === k)!.label)}
      </button>
      {view.me === view.host && ["draw", "trade", "sell", "actions", "results"].includes(view.phase) && <ForceReady send={send} />}
    </section>
  );
}

/** Host only: unsticks a game when someone can't (or won't) finish the phase. Asks twice. */
function ForceReady({ send }: { send: Send }) {
  const { t } = useT();
  const [sure, setSure] = useState(false);
  return (
    <div className="force-ready">
      <h3>{t("Stuck game", "Partie bloquée")}</h3>
      <p className="quiet small">{t(
        "If someone can't finish this phase, make everyone ready. Unanswered card questions get a default answer (new cards on display, the Omen Stone keeps the highest base value, the Spymaster's Mirror reveals the first reserve card, the Necklace destroys the lowest). A sale that isn't valid becomes an empty sale, and an Eye of Ra nobody picked for destroys the lowest base value.",
        "Si quelqu'un ne peut pas finir cette phase, rendez tout le monde prêt. Les questions des cartes sans réponse reçoivent une réponse par défaut (nouvelles cartes en vitrine, la Pierre du Présage garde la plus haute valeur de base, le Miroir du Maître Espion révèle la première carte de la réserve, le Collier détruit les plus basses). Une vente non valide devient une vente vide, et un Œil de Râ sans choix détruit la plus basse valeur de base.")}</p>
      <button className={`btn ${sure ? "primary" : ""}`} onClick={() => { if (!sure) { setSure(true); return; } send({ type: "forceReady" }); setSure(false); }} onBlur={() => setSure(false)}>
        {sure ? t("Click again: everyone ready", "Cliquez encore : tout le monde prêt") : t("Make everyone ready", "Rendre tout le monde prêt")}
      </button>
    </div>
  );
}
