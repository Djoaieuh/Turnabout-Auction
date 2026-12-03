import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Card } from "../cards/types.js";
import { sell } from "../engine/sell.js";
import type { PlayerResult, SellResult } from "../engine/types.js";
import { cards, catalog, ChoiceControls, colour, eraName, setName, UnveilChoices, version } from "./shared.js";
import { inLang, setLabel, type Lang } from "../i18n.js";
import { LangProvider, LangSwitch, useT } from "./i18n.js";
import {
  canAttachTo, containerSize, decodeState, effectiveCard, encodeState, initialState, mapNodes, newNode, newPlayer, newUid,
  saleProblems, toSellInput, walk, type UINode, type UIPlayer, type UIState,
} from "./state.js";
import "./styles.css";

// ---------------- small pieces ----------------

function name(c: Card, lang: Lang) {
  return lang === "fr" && c.fr.name ? c.fr.name : c.name;
}

function CardPicker({ onPick, filter, placeholder, lang }: { onPick: (id: string) => void; filter?: (c: Card) => boolean; placeholder: string; lang: Lang }) {
  const groups = new Map<string, Card[]>();
  for (const c of cards) {
    if (filter && !filter(c)) continue;
    const g = c.era === "N/A" ? (lang === "fr" ? "Sans époque" : "No Era") : `${eraName(c.era, lang)} · ${setLabel(c.set, lang)}`;
    groups.set(g, [...(groups.get(g) ?? []), c]);
  }
  if (!groups.size) return null;
  return (
    <select className="picker" value="" onChange={(e) => e.target.value && onPick(e.target.value)}>
      <option value="">{placeholder}</option>
      {[...groups].map(([g, list]) => (
        <optgroup key={g} label={g}>
          {list.map((c) => <option key={c.id} value={c.id}>{name(c, lang)} ({c.baseValue ?? "?"})</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function Num({ value, onChange, min = 0, label }: { value: number; onChange: (n: number) => void; min?: number; label: string }) {
  return (
    <label className="num">
      <span>{label}</span>
      <input type="number" min={min} value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </label>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (b: boolean) => void; label: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

// ---------------- one artefact in the sale ----------------

interface NodeProps {
  node: UINode;
  how?: "attached" | "stored";
  player: UIPlayer;
  state: UIState;
  result?: PlayerResult;
  update: (f: (p: UIPlayer) => UIPlayer) => void;
}

function NodeEditor({ node, how, player, state, result, update }: NodeProps) {
  const { t, lang } = useT();
  const printed = catalog.get(node.card)!;
  const card = effectiveCard(node, player.sale, catalog);
  const setNode = (f: (n: UINode) => UINode | null) => update((p) => ({ ...p, sale: mapNodes(p.sale, (n) => (n.uid === node.uid ? f(n) : n)) }));
  const setFlag = (k: keyof UINode["flags"], v: boolean) => setNode((n) => ({ ...n, flags: { ...n.flags, [k]: v } }));
  const choice = player.choices[node.uid];
  const setChoice = (v: unknown) => update((p) => ({ ...p, choices: { ...p.choices, [node.uid]: v } }));
  const items = walk(player.sale).map((w) => w.node);
  const itemName = (uid: string) => {
    const n = items.find((x) => x.uid === uid);
    return n ? name(effectiveCard(n, player.sale, catalog), lang) : "?";
  };
  const units = result?.units.filter((u) => u.uid === node.uid || u.uid.startsWith(`${node.uid}#`)) ?? [];
  const manual = result?.manual.find((m) => m.uid === node.uid);
  const entry = player.manual[node.uid] ?? {};
  const setManual = (k: "flat" | "mult" | "gold", v: number) =>
    update((p) => ({ ...p, manual: { ...p.manual, [node.uid]: { ...p.manual[node.uid], [k]: v || undefined } } }));
  const hasSecretScroll = items.some((n) => effectiveCard(n, player.sale, catalog).id === "secret_scroll");
  const others = state.players.filter((p) => p.id !== player.id);
  const text = lang === "fr" && card.fr.text ? card.fr.text : card.text;
  const kw = lang === "fr" && card.fr.keyword ? card.fr.keyword : card.keywordRaw;

  return (
    <div className={`node ${how ?? ""}`}>
      <div className="node-head" style={{ borderColor: colour(card) }}>
        <span className="set" style={{ background: colour(card) }}>{setName(card, lang)}</span>
        {how && <span className="how">{how === "attached" ? t("attached", "attaché") : t("stored", "stocké")}</span>}
        <strong>{name(card, lang)}</strong>
        {printed.id !== card.id && <em className="muted"> ({name(printed, lang)})</em>}
        <span className="base">{card.baseValue ?? "?"}</span>
        <span className="value">{units.length ? `→ ${units.reduce((s, u) => s + u.value, 0)}` : ""}</span>
        <button className="x" title={t("Remove", "Retirer")} onClick={() => setNode(() => null)}>×</button>
      </div>
      {kw && <div className="kw">{kw}</div>}
      <div className="text">{text}</div>

      <div className="controls">
        {printed.id === "convincing_forgery" && (
          <label>{t("Copies", "Copie")}{" "}
            <select value={node.copies ?? ""} onChange={(e) => setNode((n) => ({ ...n, copies: e.target.value || undefined }))}>
              <option value="">{t("choose…", "choisir…")}</option>
              {items.filter((x) => x.uid !== node.uid && x.card !== "convincing_forgery").map((x) => <option key={x.uid} value={x.uid}>{itemName(x.uid)}</option>)}
            </select>
          </label>
        )}
        {card.id === "hermess_sandals" && <Check label={t("Obtained this turn", "Obtenu ce tour-ci")} checked={!!node.flags.obtainedThisTurn} onChange={(v) => setFlag("obtainedThisTurn", v)} />}
        {card.id === "exotic_vase" && <Check label={t("Obtained by trade", "Obtenu par échange")} checked={!!node.flags.obtainedByTrade} onChange={(v) => setFlag("obtainedByTrade", v)} />}
        {(card.id === "shinobi_mask" || hasSecretScroll) && <Check label={t("Revealed this turn", "Révélé ce tour-ci")} checked={!!node.flags.revealedThisTurn} onChange={(v) => setFlag("revealedThisTurn", v)} />}

        <ChoiceControls
          lang={lang}
          cardId={card.id} uid={node.uid} choice={choice} setChoice={setChoice}
          items={items.map((x) => ({ uid: x.uid, label: itemName(x.uid), set: effectiveCard(x, player.sale, catalog).set }))}
          kept={player.kept.map((k) => ({ uid: k.uid, label: name(catalog.get(k.card)!, lang) }))}
          sets={[...new Set(items.map((x) => effectiveCard(x, player.sale, catalog).set))]}
          others={others.map((p) => ({ uid: p.id, label: p.id }))}
        />

        {containerSize(card) > node.stored.length && (
          <CardPicker lang={lang} placeholder={t(`+ store inside (${node.stored.length}/${containerSize(card)})`, `+ stocker dedans (${node.stored.length}/${containerSize(card)})`)} filter={(c) => containerSize(c) === 0} onPick={(id) => setNode((n) => ({ ...n, stored: [...n.stored, newNode(id)] }))} />
        )}
        {node.attached.length === 0 && <CardPicker lang={lang} placeholder={t("+ attach", "+ attacher")} filter={(c) => canAttachTo(c, card)} onPick={(id) => setNode((n) => ({ ...n, attached: [...n.attached, newNode(id)] }))} />}
      </div>

      {manual && (
        <div className="manual">
          <strong>{manual.status === "outdated" ? t("This card's text changed since the app's code was written.", "Le texte de cette carte a changé depuis l'écriture du code de l'app.") : t("Not automated yet.", "Pas encore automatisée.")}</strong> {t("Enter its effect by hand:", "Saisissez son effet à la main :")}
          <Num label={t("+ sell value", "+ valeur de vente")} min={-9999} value={entry.flat ?? 0} onChange={(v) => setManual("flat", v)} />
          <Num label={t("× multiplier", "× multiplicateur")} value={entry.mult ?? 0} onChange={(v) => setManual("mult", v)} />
          <Num label={t("+ gold", "+ or")} min={-9999} value={entry.gold ?? 0} onChange={(v) => setManual("gold", v)} />
        </div>
      )}

      {units.length > 0 && (
        <ul className="lines">
          {units.map((u) => <li key={u.uid}>{units.length > 1 && <span className="muted">{u.name.match(/\(\d\/\d\)/)?.[0]} </span>}{u.line}</li>)}
        </ul>
      )}

      {node.attached.map((n) => <NodeEditor key={n.uid} node={n} how="attached" player={player} state={state} result={result} update={update} />)}
      {node.stored.map((n) => <NodeEditor key={n.uid} node={n} how="stored" player={player} state={state} result={result} update={update} />)}
    </div>
  );
}

// ---------------- one player ----------------

function PlayerPanel({ player, state, result, all, update, remove }: {
  player: UIPlayer; state: UIState; result?: PlayerResult; all: SellResult | null;
  update: (f: (p: UIPlayer) => UIPlayer) => void; remove?: () => void;
}) {
  const { t, lang } = useT();
  const others = state.players.filter((p) => p.id !== player.id);
  const problems = inLang(lang, () => saleProblems(player, catalog));

  return (
    <section className="player">
      <div className="player-setup">
        <h2>
          <input className="pname" value={player.id} onChange={(e) => {
            const id = e.target.value;
            update((p) => ({ ...p, id }));
          }} />
          {remove && <button className="link" onClick={remove}>{t("remove player", "retirer le joueur")}</button>}
        </h2>

        <h3>{t("Selling", "En vente")}</h3>
        {player.sale.length === 0 && <p className="muted">{t("Nothing yet. Add the artefacts this player sells.", "Rien pour l'instant. Ajoutez les artéfacts que ce joueur vend.")}</p>}
        {player.sale.map((n) => <NodeEditor key={n.uid} node={n} player={player} state={state} result={result} update={update} />)}
        <CardPicker lang={lang} placeholder={t("+ add an artefact to the sale", "+ ajouter un artéfact à la vente")} onPick={(id) => update((p) => ({ ...p, sale: [...p.sale, newNode(id)] }))} />
        {problems.length > 0 && <ul className="problems">{problems.map((m) => <li key={m}>{m}</li>)}</ul>}

        <div className="altar">
          <UnveilChoices lang={lang} sales={state.players.map((p) => ({ owner: p.id, sale: p.sale }))} mine={player.sale} myUnits={result?.units ?? []} gone={new Set((all?.players ?? []).flatMap((x) => x.destroyed.filter((d) => d.from === "sale").map((d) => d.uid)))}
            choices={player.choices} setChoice={(k, v) => update((p) => ({ ...p, choices: { ...p.choices, [k]: v } }))} />
        </div>

        <h3>{t("Kept in hand", "Gardé en main")}</h3>
        <div className="chips">
          {player.kept.map((k) => (
            <span key={k.uid} className="chip" style={{ borderColor: colour(catalog.get(k.card)!) }}>
              {name(catalog.get(k.card)!, lang)} <button className="x" onClick={() => update((p) => ({ ...p, kept: p.kept.filter((x) => x.uid !== k.uid) }))}>×</button>
            </span>
          ))}
          <CardPicker lang={lang} placeholder={t("+ add a card kept in hand", "+ ajouter une carte gardée en main")} onPick={(id) => update((p) => ({ ...p, kept: [...p.kept, { uid: newUid(), card: id }] }))} />
        </div>

        <h3>{t("This turn", "Ce tour-ci")}</h3>
        <div className="facts">
          <Num label={t("Gold at the reveal", "Or au moment de la révélation")} value={player.gold} onChange={(v) => update((p) => ({ ...p, gold: v }))} />
          <Num label={t("Trades taken part in", "Échanges auxquels il a participé")} value={player.trades} onChange={(v) => update((p) => ({ ...p, trades: v }))} />
          <Num label={t("Map Pieces sold on earlier turns", "Morceaux de la Carte du Capitaine Kidd vendus aux tours précédents")} value={player.mapPartsSoldBefore} onChange={(v) => update((p) => ({ ...p, mapPartsSoldBefore: v }))} />
          <Num label={t("Own cards destroyed earlier", "Ses cartes détruites plus tôt")} value={player.destroyedBefore} onChange={(v) => update((p) => ({ ...p, destroyedBefore: v }))} />
          <Check label={t("Took part in the first trade", "A participé au premier échange")} checked={player.firstTrade} onChange={(v) => update((p) => ({ ...p, firstTrade: v }))} />
          {others.length > 0 && (
            <span>{t("Traded with:", "A échangé avec :")}{" "}
              {others.map((o) => (
                <Check key={o.id} label={o.id} checked={player.tradedWith.includes(o.id)}
                  onChange={(v) => update((p) => ({ ...p, tradedWith: v ? [...p.tradedWith, o.id] : p.tradedWith.filter((x) => x !== o.id) }))} />
              ))}
            </span>
          )}
        </div>
      </div>

      <div className="player-result">
        <h3>{t("Result", "Résultat")}</h3>
        {!result || (!result.units.length && !result.gold.length) ? <p className="muted">{t("No sale yet.", "Pas encore de vente.")}</p> : (
          <>
            <table className="totals">
              <tbody>
                <tr><td>{t("Sale", "Vente")}</td><td>{result.cappedFrom ? <><s>{result.cappedFrom}</s> {result.saleTotal} <span className="muted">({name(catalog.get("serpents_eye")!, lang)})</span></> : result.saleTotal}</td></tr>
                {result.gold.map((g, k) => <tr key={k}><td>{g.source}</td><td>{g.amount >= 0 ? "+" : ""}{g.amount}</td></tr>)}
                <tr className="grand"><td>{t("Gold earned", "Or gagné")}</td><td>{result.total}</td></tr>
                <tr><td className="muted">{t("New gold", "Nouvel or")}</td><td className="muted">{player.gold + result.total}</td></tr>
              </tbody>
            </table>
            {result.destroyed.length > 0 && <p><strong>{t("Destroyed:", "Détruits :")}</strong> {result.destroyed.map((d) => t(`${d.name}${d.count > 1 ? ` (counts ${d.count})` : ""} by ${d.by}`, `${d.name}${d.count > 1 ? ` (compte pour ${d.count})` : ""} par ${d.by}`)).join(" · ")}</p>}
            {result.nextTurn.length > 0 && <p><strong>{t("Next turn:", "Au prochain tour :")}</strong> {result.nextTurn.map((n) => `${n.effect} (${n.source})`).join(" · ")}</p>}
            {result.prompts.length > 0 && <p className="muted">{t("Using defaults:", "Choix par défaut :")} {result.prompts.map((p) => p.message).join(" ")}</p>}
          </>
        )}
        {all && all.players.length > 1 && (
          <table className="everyone">
            <thead><tr><th>{t("Player", "Joueur")}</th><th>{t("Sale", "Vente")}</th><th>{t("Gold earned", "Or gagné")}</th></tr></thead>
            <tbody>{all.players.map((p) => <tr key={p.id} className={p.id === player.id ? "me" : ""}><td>{p.id}</td><td>{p.saleTotal}</td><td>{p.total}</td></tr>)}</tbody>
          </table>
        )}
      </div>
    </section>
  );
}

// ---------------- the page ----------------

function App() {
  const { t, lang } = useT();
  const [state, setState] = useState<UIState>(() => decodeState(location.hash.slice(1)) ?? initialState(lang));
  const [tab, setTab] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => { history.replaceState(null, "", `#${encodeState(state)}`); }, [state]);
  useEffect(() => { document.title = t("Turnabout Auction – Sell calculator", "Turnabout Auction – Calculateur de vente"); }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const result = useMemo<SellResult | null>(() => {
    try { return sell(toSellInput(state), cards, lang); } catch (e) { console.error(e); return null; }
  }, [state, lang]);

  const player = state.players[Math.min(tab, state.players.length - 1)];
  const updatePlayer = (idx: number) => (f: (p: UIPlayer) => UIPlayer) =>
    setState((s) => {
      const before = s.players[idx];
      const after = f(before);
      // keep "traded with" pointing at the right player after a rename
      const players = s.players.map((p, i) => (i === idx ? after : { ...p, tradedWith: p.tradedWith.map((t) => (t === before.id ? after.id : t)) }));
      return { ...s, players };
    });

  return (
    <main>
      <header>
        <h1>Turnabout Auction <span>{t("sell calculator", "calculateur de vente")}</span></h1>
        <div className="bar">
          <span className="muted">{t(`Cards: version ${version ?? "?"}`, `Cartes : version ${version ?? "?"}`)}</span>
          <label>{t("Turn", "Tour")}{" "}
            <select value={state.turn} onChange={(e) => setState((s) => ({ ...s, turn: Number(e.target.value) }))}>
              {[1, 2, 3, 4, 5].map((k) => <option key={k} value={k}>{k}{k === 5 ? t(" (last)", " (dernier)") : ""}</option>)}
            </select>
          </label>
          <LangSwitch />
          <button onClick={() => { navigator.clipboard?.writeText(location.href); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? t("Link copied", "Lien copié") : t("Copy link to this sale", "Copier le lien de cette vente")}</button>
          <button className="link" onClick={() => { setState(initialState(lang)); setTab(0); }}>{t("Start over", "Recommencer")}</button>
          <a href="./">{t("Back to the game", "Retour au jeu")}</a>
        </div>
      </header>

      <nav className="tabs">
        {state.players.map((p, i) => (
          <button key={i} className={i === tab ? "on" : ""} onClick={() => setTab(i)}>
            {p.id || t(`Player ${i + 1}`, `Joueur ${i + 1}`)} <span className="muted">{result?.players[i]?.total ?? 0}</span>
          </button>
        ))}
        {state.players.length < 8 && (
          <button className="add" onClick={() => {
            setState((s) => ({ ...s, players: [...s.players, newPlayer(t(`Player ${s.players.length + 1}`, `Joueur ${s.players.length + 1}`))] }));
            setTab(state.players.length);
          }}>{t("+ another player", "+ un autre joueur")}</button>
        )}
      </nav>
      <p className="hint muted">{t("Add other players only when their sales matter", "Ajoutez d'autres joueurs seulement quand leurs ventes comptent")} ({["victors_crown", "champions_chariot", "sun_disk", "crown_of_ra", "lens_of_ra", "eye_of_ra", "spear_of_mercy", "midass_coin"].map((id) => name(catalog.get(id)!, lang)).join(", ")}).</p>

      <PlayerPanel
        key={tab}
        player={player}
        state={state}
        result={result?.players[Math.min(tab, state.players.length - 1)]}
        all={result}
        update={updatePlayer(Math.min(tab, state.players.length - 1))}
        remove={state.players.length > 1 ? () => { setState((s) => ({ ...s, players: s.players.filter((_, i) => i !== tab) })); setTab(0); } : undefined}
      />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>);
