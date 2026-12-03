// The page language (English or French) for everything on screen: wording, cards and numbers.
// Wording sits next to its translation where it's used: t("Ready", "Prêt").
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { num, type Bi, type Lang } from "../i18n.js";

const KEY = "turnabout:lang";

/** The saved choice, or the browser's language the first time. */
function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "fr") return saved;
  } catch { /* private mode */ }
  return navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en";
}

const LangContext = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: "en", setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, set] = useState<Lang>(initialLang);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = (l: Lang) => { try { localStorage.setItem(KEY, l); } catch { /* ignore */ } set(l); };
  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
}

export type T = (en: string, fr: string) => string;
export const tFor = (lang: Lang): T => (en, fr) => (lang === "fr" ? fr : en);

/** { t, lang, setLang, n }: t("English", "Français"), n(1070) → "1,070" / "1 070". */
export function useT() {
  const { lang, setLang } = useContext(LangContext);
  return { t: tFor(lang), lang, setLang, n: (x: number) => num(x, lang) };
}

/** A message the server sent in both languages. */
export type ServerText = Bi;

/** The EN / FR switch. */
export function LangSwitch({ className = "" }: { className?: string }) {
  const { lang, setLang, t } = useT();
  return (
    <div className={`lang-switch ${className}`} role="group" aria-label={t("Language", "Langue")}>
      {(["en", "fr"] as const).map((l) => (
        <button key={l} type="button" className={lang === l ? "on" : ""} aria-pressed={lang === l} onClick={() => setLang(l)} lang={l} title={l === "en" ? "English" : "Français"}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
