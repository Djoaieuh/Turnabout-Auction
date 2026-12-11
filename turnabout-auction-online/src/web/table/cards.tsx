// Cards as physical objects on the table: Joe's renders, a card back, and the hover zoom.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cardName, cardText, CardText, catalog, colour, PriorityRibbon, setName, splitKeywords, type Lang } from "../shared.js";
import { cardLabel } from "../../i18n.js";
import { useT } from "../i18n.js";

/** Card renders are 520 × 640. */
export const CARD_RATIO = 640 / 520;
export const cardH = (w: number) => Math.round(w * CARD_RATIO);

interface Zoom { id: string; lang: Lang; lines?: string[] }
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
  // always on the right of the screen, wherever the card is
  return (
    <div className="zoom right" aria-hidden>
      <CardArt id={zoom.id} lang={zoom.lang} w={320} />
      {zoom.lines && zoom.lines.length > 0 && <div className="zoom-lines">{zoom.lines.map((l, i) => <div key={i}>{l}</div>)}</div>}
    </div>
  );
}

const failed = new Set<string>();

/** The fallback face is laid out once at this size and scaled, so it looks the same at any card size. */
const FACE_W = 260;

/** The card render, or a drawn card face (same proportions) if there's no image for it. */
export function CardArt({ id, lang, w }: { id: string; lang: Lang; w: number }) {
  const [, force] = useState(0);
  const src = `cards/${lang}/${id}.png`;
  if (failed.has(src) || !catalog.has(id)) return <FallbackFace id={id} lang={lang} w={w} />;
  return <img className="art" src={src} alt={catalog.get(id) ? cardLabel(catalog.get(id)!, lang) : id} draggable={false} onError={() => { failed.add(src); force((n) => n + 1); }} />;
}

function FallbackFace({ id, lang, w }: { id: string; lang: Lang; w: number }) {
  const c = catalog.get(id);
  const kws = c && splitKeywords(c, lang);
  const kw = kws?.rest;
  return (
    <div className="art-fallback">
      <div className="face" style={{ width: FACE_W, height: cardH(FACE_W), transform: `scale(${w / FACE_W})` }}>
        {c ? (
          <>
            <div className="face-head" style={{ background: colour(c) }}><span>{setName(c, lang)}</span><b>{c.baseValue ?? "?"}</b></div>
            <div className="face-name">{cardName(c, lang)}</div>
            {kws?.priority && <PriorityRibbon value={kws.priority.value} label={kws.priority.label} className="face-kw pri-ribbon" />}
            {kw && <div className="face-kw" style={{ background: colour(c) }}>{kw}</div>}
            <div className="face-text"><CardText text={cardText(c, lang)} /></div>
          </>
        ) : <div className="face-name">{id}</div>}
      </div>
    </div>
  );
}

export function Card({ id, uid, lang, w, onClick, selected, dim, tag, value, badge, lines, children, className = "", style }: {
  id: string; uid: string; lang: Lang; w: number; onClick?: () => void; selected?: boolean; dim?: boolean;
  tag?: string; value?: number | string; badge?: { text: string; tone: "new" | "sel" | "info" }; lines?: string[]; children?: ReactNode; className?: string; style?: CSSProperties;
}) {
  const setZoom = useContext(ZoomContext);
  return (
    <div
      className={`card ${onClick ? "clickable" : ""} ${selected ? "selected" : ""} ${dim ? "dim" : ""} ${className}`}
      style={{ width: w, height: cardH(w), ...style }}
      data-uid={uid}
      onClick={onClick}
      onMouseEnter={() => setZoom({ id, lang, lines })}
      onMouseLeave={() => setZoom(null)}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } : undefined}
    >
      <CardArt id={id} lang={lang} w={w} />
      {badge && <span className={`card-badge ${badge.tone}`}>{badge.text}</span>}
      {tag && <span className="card-tag">{tag}</span>}
      {value !== undefined && <span className="card-value">{value}</span>}
      {children}
    </div>
  );
}

export function Back({ w, style, className = "" }: { w: number; style?: CSSProperties; className?: string }) {
  return <div className={`card back ${className}`} style={{ width: w, height: cardH(w), ...style }}><span /></div>;
}

/**
 * A row of cards that never resizes them: when they don't fit, the row scrolls sideways
 * (arrows, mouse wheel, trackpad or drag on touch), one page at a time.
 */
export function Carousel({ children, gap = 8, className = "", align = "center", label = "cards" }: {
  children: ReactNode; gap?: number; className?: string; align?: "center" | "start"; label?: string;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    const next = { left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 };
    setEdges((e) => (e.left === next.left && e.right === next.right ? e : next));
  };
  useLayoutEffect(update);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    // a plain mouse wheel scrolls the row sideways
    const wheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollBy({ left: e.deltaY });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener("wheel", wheel); };
  }, []);
  const page = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: "smooth" });
  return (
    <div className={`carousel ${edges.left ? "more-left" : ""} ${edges.right ? "more-right" : ""} ${className}`}>
      <div className={`car-track ${align}`} ref={ref} onScroll={update} style={{ gap }}>{children}</div>
      {edges.left && <button type="button" className="car-arrow left" onClick={() => page(-1)} aria-label={t(`Previous ${label}`, `${label} précédentes`)}>‹</button>}
      {edges.right && <button type="button" className="car-arrow right" onClick={() => page(1)} aria-label={t(`More ${label}`, `${label} suivantes`)}>›</button>}
    </div>
  );
}
