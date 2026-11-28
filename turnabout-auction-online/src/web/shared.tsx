// Pieces shared by the calculator page and the online table.
import cardData from "../../data/cards.json" with { type: "json" };
import type { Card } from "../cards/types.js";

export type Lang = "en" | "fr";

export const cards = cardData.cards as unknown as Card[];
export const catalog = new Map(cards.map((c) => [c.id, c]));
export const version = cardData.version as string | null;

// Sampled from Joe's card renders
const SET_COLOURS: Record<string, string> = {
  Cleopatra: "#b9862d", "Mummy's Curse": "#5f4b88", "God of the Sun": "#c97020",
  "Lost Treasure": "#9a5d26", "Smuggler's Cache": "#314858", "Trading Company": "#267d75",
  "The Arts": "#417d5b", "Olympic Games": "#a9502e", "Greek Marketplace": "#7e8535",
  Ninja: "#413a5b", Samurai: "#9f3b43", Monk: "#cd7c2a",
  "Hunger of the Gods": "#902a25", "The Final Eclipse": "#4f3c69", "Curse of the Serpent": "#337f61",
};
export const colour = (c: Card) => SET_COLOURS[c.set] ?? "#747474";

// From Localization.md
const SET_FR: Record<string, string> = {
  Cleopatra: "Cléopâtre", "Mummy's Curse": "Malédiction de la Momie", "God of the Sun": "Dieu du Soleil",
  "Lost Treasure": "Trésor Perdu", "Smuggler's Cache": "Cache du Contrebandier", "Trading Company": "Compagnie Commerciale",
  "The Arts": "Les Arts", "Olympic Games": "Jeux Olympiques", "Greek Marketplace": "Marché Grec",
  Ninja: "Ninja", Samurai: "Samouraï", Monk: "Moine",
  "Hunger of the Gods": "Faim des Dieux", "The Final Eclipse": "L'Éclipse Finale", "Curse of the Serpent": "Malédiction du Serpent",
};
const ERA_FR: Record<string, string> = {
  Egyptian: "Égyptienne", Pirate: "Pirate", "Ancient Greece": "de la Grèce Antique", "Feudal Japan": "du Japon Féodal", "Aztec Empire": "de l'Empire Aztèque",
};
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
export function ChoiceControls({ cardId, uid, items, kept, sets, others, choice, setChoice }: {
  cardId: string; uid: string; items: Opt[]; kept: Opt[]; sets: string[]; others: Opt[];
  choice: unknown; setChoice: (v: unknown) => void;
}) {
  const str = (choice as string) ?? "";
  const arr = (choice as string[]) ?? [];
  const rec = (choice as Record<string, string>) ?? {};
  switch (cardId) {
    case "cleopatras_pearls":
    case "victors_crown":
      return (
        <label>{cardId === "cleopatras_pearls" ? "Gives +10 to" : "If highest, double"}{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">{cardId === "cleopatras_pearls" ? "itself" : "best choice"}</option>
            {items.map((x) => <option key={x.uid} value={x.uid}>{x.label}{x.uid === uid ? " (this)" : ""}</option>)}
          </select>
        </label>
      );
    case "obsidian_dagger":
      return (
        <label>Destroys{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">first card in hand</option>
            {kept.map((k) => <option key={k.uid} value={k.uid}>{k.label}</option>)}
          </select>
        </label>
      );
    case "ceremonial_torch":
      return kept.length ? (
        <span>Destroys (last turn):{" "}
          {kept.map((k) => (
            <label key={k.uid} className="check">
              <input type="checkbox" checked={arr.includes(k.uid)} onChange={(e) => setChoice(e.target.checked ? [...arr, k.uid].slice(0, 3) : arr.filter((u) => u !== k.uid))} /> {k.label}
            </label>
          ))}
        </span>
      ) : null;
    case "balancing_stones":
      return (
        <label>Swap base values of{" "}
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
        <label>If tied, most is{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">first Set</option>
            {sets.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
      );
    case "spear_of_mercy":
      return others.length > 1 ? (
        <label>If others tie for least gold, pay{" "}
          <select value={str} onChange={(e) => setChoice(e.target.value || undefined)}>
            <option value="">first</option>
            {others.map((p) => <option key={p.uid} value={p.uid}>{p.label}</option>)}
          </select>
        </label>
      ) : null;
    case "trade_charter":
      return (
        <span>Double:{" "}
          {sets.map((s) => (
            <select key={s} value={rec[s] ?? ""} onChange={(e) => setChoice({ ...rec, [s]: e.target.value })}>
              <option value="">{s}: first</option>
              {items.filter((x) => x.set === s).map((x) => <option key={x.uid} value={x.uid}>{x.label}</option>)}
            </select>
          ))}
        </span>
      );
    default:
      return null;
  }
}

export const HAS_CHOICE = new Set(["cleopatras_pearls", "victors_crown", "obsidian_dagger", "ceremonial_torch", "balancing_stones", "rearguard_banner", "spear_of_mercy", "trade_charter"]);
