// Cards as physical objects on the table: Joe's renders, a card back, and the hover zoom.
import { createContext, useContext, useState, type ReactNode } from "react";
import { CardFace, catalog, type Lang } from "../shared.js";

export type Size = "s" | "m" | "l";

interface Zoom { id: string; lang: Lang; x: number; lines?: string[] }
const ZoomContext = createContext<(z: Zoom | null) => void>(() => {});

export function ZoomProvider({ children }: { children: ReactNode }) {
  const [zoom, setZoom] = useState<Zoom | null>(null);
  return (
    <ZoomContext.Provider value={setZoom}>
      {children}
      {zoom && <ZoomLayer zoom={zoom} />}
    </ZoomContext.Provider>
  );
}

function ZoomLayer({ zoom }: { zoom: Zoom }) {
  const left = zoom.x > window.innerWidth / 2;
  return (
    <div className={`zoom ${left ? "left" : "right"}`} aria-hidden>
      <CardArt id={zoom.id} lang={zoom.lang} />
      {zoom.lines && zoom.lines.length > 0 && <div className="zoom-lines">{zoom.lines.map((l, i) => <div key={i}>{l}</div>)}</div>}
    </div>
  );
}

const failed = new Set<string>();

/** The card render, or a drawn card face if there's no image for it. */
export function CardArt({ id, lang }: { id: string; lang: Lang }) {
  const [, force] = useState(0);
  const src = `cards/${lang}/${id}.png`;
  if (failed.has(src) || !catalog.has(id)) return <div className="art-fallback"><CardFace id={id} lang={lang} /></div>;
  return <img className="art" src={src} alt={catalog.get(id)?.name ?? id} draggable={false} onError={() => { failed.add(src); force((n) => n + 1); }} />;
}

/** A small deterministic tilt, so cards look placed by hand. */
function tilt(uid: string) {
  let h = 0;
  for (const ch of uid) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 7) - 3) * 0.5;
}

export function Card({ id, uid, lang, size = "m", onClick, selected, dim, tag, value, lines, children, className = "" }: {
  id: string; uid: string; lang: Lang; size?: Size; onClick?: () => void; selected?: boolean; dim?: boolean;
  tag?: string; value?: number; lines?: string[]; children?: ReactNode; className?: string;
}) {
  const setZoom = useContext(ZoomContext);
  return (
    <div
      className={`card ${size} ${onClick ? "clickable" : ""} ${selected ? "selected" : ""} ${dim ? "dim" : ""} ${className}`}
      style={{ ["--tilt" as string]: `${tilt(uid)}deg` }}
      onClick={onClick}
      onMouseEnter={(e) => setZoom({ id, lang, x: e.clientX, lines })}
      onMouseLeave={() => setZoom(null)}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } : undefined}
    >
      <CardArt id={id} lang={lang} />
      {tag && <span className="card-tag">{tag}</span>}
      {value !== undefined && <span className="card-value">{value}</span>}
      {children}
    </div>
  );
}

export function Back({ size = "m", uid = "back" }: { size?: Size; uid?: string }) {
  return <div className={`card back ${size}`} style={{ ["--tilt" as string]: `${tilt(uid)}deg` }}><span>TA</span></div>;
}

export function Pile({ count, label, size = "m", top, lang }: { count: number; label: string; size?: Size; top?: { id: string; uid: string }; lang: Lang }) {
  const layers = Math.min(4, Math.ceil(count / 12));
  return (
    <div className="pile">
      <div className="pile-stack">
        {Array.from({ length: layers }, (_, i) => <div key={i} className={`card back ${size} layer`} style={{ ["--i" as string]: i }} />)}
        {top ? <Card id={top.id} uid={top.uid} lang={lang} size={size} className="pile-top" /> : count > 0 ? <Back size={size} uid={label} /> : <div className={`card ${size} empty`} />}
      </div>
      <div className="pile-label">{label} <b>{count}</b></div>
    </div>
  );
}

export function Coins({ gold }: { gold: number }) {
  return <span className="coins"><i />{gold}</span>;
}
