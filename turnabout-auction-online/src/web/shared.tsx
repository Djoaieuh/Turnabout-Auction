// Pieces shared by the calculator page and the online table.
import cardData from "../../data/cards.json" with { type: "json" };
import type { Card } from "../cards/types.js";
import { ERA_FR, SET_FR } from "../i18n.js";
import { ON_UNVEILING } from "../engine/handlers.js";
import type { SaleNode } from "../engine/types.js";
import { effectiveCard, walkSale } from "../game/validate.js";

export type { Lang } from "../i18n.js";
import type { Lang } from "../i18n.js";

export const cards = cardData.cards as unknown as Card[];
export const catalog = new Map(cards.map((c) => [c.id, c]));
export const version = cardData.version as string | null;

// Sampled from Joe's card renders
const SET_COLOURS: Record<string, string> = {
  Cleopatra: "#b9862d", "Mummy's Curse": "#5f4b88", "God of the Sun": "#c97020",
  "Captain Kidd's Treasure": "#9a5d26", "Black Market": "#314858", "Royal Trading Company": "#267d75",
  "The Arts": "#417d5b", "Olympic Games": "#a9502e", "Greek Marketplace": "#7e8535",
  Ninja: "#413a5b", Samurai: "#9f3b43", Monk: "#cd7c2a",
  "Hunger of the Gods": "#902a25", "The Final Eclipse": "#4f3c69", "Curse of the Serpent": "#337f61",
};
export const colour = (c: Card) => SET_COLOURS[c.set] ?? "#747474";

// From Localization.md
export const eraName = (era: string, lang: Lang) => (lang === "fr" ? `Époque ${ERA_FR[era] ?? era}` : era);

export const cardName = (c: Card, lang: Lang) => (lang === "fr" && c.fr.name ? c.fr.name : c.name);
export const cardText = (c: Card, lang: Lang) => (lang === "fr" && c.fr.text ? c.fr.text : c.text);
export const cardKeyword = (c: Card, lang: Lang) => (lang === "fr" && c.fr.keyword ? c.fr.keyword : c.keywordRaw);
export const setName = (c: Card, lang: Lang) =>
  c.set === "N/A" ? (lang === "fr" ? "Sans Collection" : "No Set") : lang === "fr" ? SET_FR[c.set] ?? c.set : c.set;
export const nameOf = (id: string, lang: Lang) => {
  const c = catalog.get(id);
  return c ? cardName(c, lang) : id;
};

/** A card as it appears on the table. */
export function CardFace({ id, lang, small, children, selected, onClick, note }: {
  id: string; lang: Lang; small?: boolean; children?: React.ReactNode; selected?: boolean; onClick?: () => void; note?: string;
}) {
  const c = catalog.get(id);
  if (!c) return null;
  const kw = cardKeyword(c, lang);
  return (
    <div className={`cardface ${small ? "small" : ""} ${selected ? "selected" : ""} ${onClick ? "clickable" : ""}`} onClick={onClick} title={small ? cardText(c, lang) : undefined}>
      <div className="cf-head" style={{ background: colour(c) }}>
        <span className="cf-set">{setName(c, lang)}</span>
        <span className="cf-base">{c.baseValue ?? "?"}</span>
      </div>
      <div className="cf-body">
        <div className="cf-name">{cardName(c, lang)}</div>
        {kw && <div className="cf-kw" style={{ background: colour(c) }}>{kw}</div>}
        {!small && <div className="cf-text">{cardText(c, lang)}</div>}
        {note && <div className="cf-note">{note}</div>}
        {children && <div className="cf-actions">{children}</div>}
      </div>
    </div>
  );
}

export function CardBack({ count }: { count?: number }) {
  return <div className="cardback">{count !== undefined ? count : ""}</div>;
}

export type Opt = { uid: string; label: string; set?: string };

/** "Of your choice" controls for one card in a sale. Returns null for cards with no choice. */
export function ChoiceControls({ cardId, uid, items, kept, sets, others, choice, setChoice, lang = "en" }: {
  cardId: string; uid: string; items: Opt[]; kept: Opt[]; sets: string[]; others: Opt[];
  choice: unknown; setChoice: (v: unknown) => void; lang?: Lang;
}) {
  const t = (en: string, fr: string) => (lang === "fr" ? fr : en);
  const setL = (s: string) => (lang === "fr" ? SET_FR[s] ?? s : s);
  const str = (choice as string) ?? "";
  const arr = (choice as string[]) ?? [];
  const rec = (choice as Record<string, string>) ?? {};
  switch (cardId) {
    case "cleopatras_pearls":
    case "victors_crown":
      return (
        <label>{cardId === "cleopatras_pearls" ? t("Gives +10 to", "Donne +10 à") : t("If highest, double", "Si c'est le plus haut, doubler")}{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">{cardId === "cleopatras_pearls" ? t("itself", "elles-mêmes") : t("best choice", "meilleur choix")}</option>
            {items.map((x) => <option key={x.uid} value={x.uid}>{x.label}{x.uid === uid ? t(" (this)", " (celui-ci)") : ""}</option>)}
          </select>
        </label>
      );
    case "obsidian_dagger":
      return (
        <label>{t("Sets aside to destroy", "Met de côté pour détruire")}{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">{t("nothing", "rien")}</option>
            {kept.map((k) => <option key={k.uid} value={k.uid}>{k.label}</option>)}
          </select>
        </label>
      );
    case "torch_of_the_last_day":
      return kept.length ? (
        <span>{t("Sets aside to destroy (up to 3):", "Met de côté pour détruire (3 max.) :")}{" "}
          {kept.map((k) => (
            <label key={k.uid} className="check">
              <input type="checkbox" checked={arr.includes(k.uid)} onChange={(e) => setChoice(e.target.checked ? [...arr, k.uid].slice(0, 3) : arr.filter((u) => u !== k.uid))} /> {k.label}
            </label>
          ))}
        </span>
      ) : null;
    case "yin_yang_medallion":
      return (
        <label>{t("Swap base values of", "Échanger les valeurs de base de")}{" "}
          {[0, 1].map((i) => (
            <select key={i} value={arr[i] ?? ""} onChange={(e) => {
              const pair = [arr[0] ?? "", arr[1] ?? ""];
              pair[i] = e.target.value;
              setChoice(pair.some(Boolean) ? pair : undefined);
            }}>
              <option value="">—</option>
              {items.map((x) => <option key={x.uid} value={x.uid}>{x.label}</option>)}
            </select>
          ))}
        </label>
      );
    case "rearguard_banner":
      return (
        <label>{t("If tied, most is", "En cas d'égalité, la plus vendue est")}{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">{t("first Set", "première collection")}</option>
            {sets.map((s) => <option key={s} value={s}>{setL(s)}</option>)}
          </select>
        </label>
      );
    case "spear_of_mercy":
      return others.length > 1 ? (
        <label>{t("If others tie for least gold, pay", "Si d'autres sont à égalité avec le moins d'or, payer")}{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">{t("first", "le premier")}</option>
            {others.map((p) => <option key={p.uid} value={p.uid}>{p.label}</option>)}
          </select>
        </label>
      ) : null;
    case "merchants_globe":
      return (
        <span>{t("Double:", "Doubler :")}{" "}
          {sets.map((s) => (
            <select key={s} value={rec[s] ?? ""} onChange={(e) => setChoice({ ...rec, [s]: e.target.value })}>
              <option value="">{t(`${s}: first`, `${setL(s)} : le premier`)}</option>
              {items.filter((x) => x.set === s).map((x) => <option key={x.uid} value={x.uid}>{x.label}</option>)}
            </select>
          ))}
        </span>
      );
    default:
      return null;
  }
}

/** Cards with an "of your choice" made once the sales are unveiled (Step 3). Choices made before unveiling: SECRET_CHOICE. */
export const HAS_CHOICE = new Set(["cleopatras_pearls", "victors_crown", "rearguard_banner", "spear_of_mercy", "merchants_globe"]);

/**
 * Choices made once the sales are unveiled that aren't tied to one of your own cards: what you destroy for each Eye of Ra
 * on the table, which of your tied artefacts each Lens of Ra doubles, and the order of your own On unveiling effects.
 * `myUnits` are your sale's units as last worked out (after base value changes and the Eye of Ra).
 */
export function UnveilChoices({ sales, mine, myUnits, gone, choices, setChoice, lang }: {
  sales: { owner: string; sale: SaleNode[] }[]; mine: SaleNode[]; myUnits: { uid: string; name: string; base: number }[];
  /** uids of sold artefacts destroyed during the sale (a destroyed Lens of Ra asks nothing) */
  gone: Set<string>;
  choices: Record<string, unknown>; setChoice: (key: string, v: unknown) => void; lang: Lang;
}) {
  const t = (en: string, fr: string) => (lang === "fr" ? fr : en);
  const on = (id: string) => sales.flatMap((s) => walkSale(s.sale).filter((w) => effectiveCard(w.node, s.sale, catalog).id === id).map((w) => ({ owner: s.owner, uid: w.node.uid })));
  const items = walkSale(mine).map((w) => ({ uid: w.node.uid, id: effectiveCard(w.node, mine, catalog).id }));
  if (!items.length) return null;
  // two copies of a card get a number, so you can tell them apart
  const label = (uid: string, name: string, all: { uid: string; name: string }[]) => {
    const same = all.filter((x) => x.name === name);
    return same.length > 1 ? `${name} (${same.findIndex((x) => x.uid === uid) + 1})` : name;
  };
  const named = items.map((x) => ({ uid: x.uid, name: nameOf(x.id, lang) }));
  const itemLabel = (uid: string) => label(uid, named.find((x) => x.uid === uid)!.name, named);
  const eyes = on("eye_of_ra");
  const low = Math.min(...myUnits.map((u) => u.base)); // Lens of Ra doubles the lowest base value
  const tied = myUnits.filter((u) => u.base === low);
  const lenses = tied.length > 1 ? on("lens_of_ra").filter((l) => !gone.has(l.uid)) : [];
  const own = items.filter((x) => ON_UNVEILING.has(x.id));
  const order = [...own].sort((a, b) => {
    const o = (choices.unveilOrder as string[] | undefined) ?? [];
    const r = (x: { uid: string }) => (o.includes(x.uid) ? o.indexOf(x.uid) : o.length + own.indexOf(x as (typeof own)[number]));
    return r(a) - r(b);
  });
  const move = (k: number) => { const next = order.map((x) => x.uid); [next[k - 1], next[k]] = [next[k], next[k - 1]]; setChoice("unveilOrder", next); };
  return (
    <>
      {eyes.map((e) => (
        <div key={e.uid} className="choice"><b>{nameOf("eye_of_ra", lang)} ({e.owner})</b>{" "}
          <select value={(choices[`eye:${e.uid}`] as string) ?? ""} onChange={(ev) => setChoice(`eye:${e.uid}`, ev.target.value || undefined)}>
            <option value="">{t("choose…", "choisir…")}</option>
            {items.map((x) => <option key={x.uid} value={x.uid}>{t("destroy", "détruire")} {itemLabel(x.uid)}</option>)}
          </select>
        </div>
      ))}
      {own.length > 1 && (
        <div className="choice"><b>{t("On unveiling, in this order", "Au dévoilement, dans cet ordre")}</b>
          <ol className="order">{order.map((x, k) => (
            <li key={x.uid}>{itemLabel(x.uid)} {k > 0 && <button type="button" className="mini" onClick={() => move(k)} title={t("Move up", "Monter")}>↑</button>}</li>
          ))}</ol>
        </div>
      )}
      {lenses.map((l) => (
        <div key={l.uid} className="choice"><b>{nameOf("lens_of_ra", lang)} ({l.owner})</b>{" "}
          <label>{t("Tie for the lowest base value: double", "Égalité pour la plus basse valeur de base : doubler")}{" "}
            <select value={(choices[`lens:${l.uid}`] as string) ?? ""} onChange={(ev) => setChoice(`lens:${l.uid}`, ev.target.value || undefined)}>
              <option value="">{t("the first", "le premier")}</option>
              {tied.map((u) => <option key={u.uid} value={u.uid}>{named.some((x) => x.uid === u.uid) ? itemLabel(u.uid) : u.name}</option>)}
            </select>
          </label>
        </div>
      ))}
    </>
  );
}
/** Whether UnveilChoices has anything to ask. */
export function hasUnveilChoices(sales: { sale: SaleNode[] }[], mine: SaleNode[], myUnits: { base: number }[], gone: Set<string>) {
  const items = walkSale(mine).map((w) => effectiveCard(w.node, mine, catalog).id);
  if (!items.length) return false;
  const anywhere = (id: string) => sales.some((s) => walkSale(s.sale).some((w) => effectiveCard(w.node, s.sale, catalog).id === id && (id === "eye_of_ra" || !gone.has(w.node.uid))));
  const low = Math.min(...myUnits.map((u) => u.base)); // Lens of Ra doubles the lowest base value
  return anywhere("eye_of_ra") || items.filter((id) => ON_UNVEILING.has(id)).length > 1 || (anywhere("lens_of_ra") && myUnits.filter((u) => u.base === low).length > 1);
}
