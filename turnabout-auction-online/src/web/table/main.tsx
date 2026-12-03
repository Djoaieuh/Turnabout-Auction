import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { version } from "../shared.js";
import { LangProvider, LangSwitch, useT, type T } from "../i18n.js";
import { pick, type Lang } from "../../i18n.js";
import { Card } from "./cards.js";
import { api, clearToken, getToken, ServerError, setToken, useGame } from "./net.js";
import { Table } from "./Table.js";
import "./table.css";

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}

/** What to show when a request fails. */
const errorText = (e: unknown, lang: Lang, t: T) =>
  e instanceof ServerError ? pick(e.text, lang) : t("Can't reach the game server. Check that it's running.", "Impossible de joindre le serveur de jeu. Vérifiez qu'il est lancé.");

function Home() {
  const { t, lang } = useT();
  const [name, setName] = useState(() => localStorage.getItem("turnabout:name") ?? "");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const remember = () => localStorage.setItem("turnabout:name", name);

  const create = async () => {
    try {
      remember();
      const r = await api<{ id: string; token: string }>("/games", { name });
      setToken(r.id, r.token);
      location.hash = `#/g/${r.id}`;
    } catch (e) { setError(errorText(e, lang, t)); }
  };
  const join = async () => {
    try {
      remember();
      const id = code.trim().toUpperCase();
      const r = await api<{ id: string; token: string }>(`/games/${id}/join`, { name });
      setToken(r.id, r.token);
      location.hash = `#/g/${r.id}`;
    } catch (e) { setError(errorText(e, lang, t)); }
  };

  return (
    <div className="home-room">
      <main className="home">
        <LangSwitch className="corner" />
        <h1>Turnabout Auction</h1>
        <p className="lede">{t(`Buy, bluff and sell treasures from across the ages. Cards version ${version ?? "?"}.`, `Achetez, bluffez et vendez des trésors de toutes les époques. Version des cartes : ${version ?? "?"}.`)}</p>
        <div className="home-fan">
          <Card id="victors_crown" uid="h1" lang={lang} w={150} />
          <Card id="lens_of_ra" uid="h2" lang={lang} w={150} />
          <Card id="captain_kidds_map_piece" uid="h3" lang={lang} w={150} />
        </div>
        <label className="field">{t("Your name", "Votre nom")} <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder={t("e.g. Djo", "ex. : Djo")} /></label>
        <div className="home-actions">
          <section>
            <h2>{t("New game", "Nouvelle partie")}</h2>
            <button className="btn primary" disabled={!name.trim()} onClick={create}>{t("Create a game", "Créer une partie")}</button>
            <span className="quiet small">{t("You get a link to send to the others.", "Vous recevez un lien à envoyer aux autres.")}</span>
          </section>
          <section>
            <h2>{t("Join a game", "Rejoindre une partie")}</h2>
            <input className="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder={t("Code", "Code")} maxLength={8} aria-label={t("Game code", "Code de la partie")} />
            <button className="btn primary" disabled={!name.trim() || !code.trim()} onClick={join}>{t("Join", "Rejoindre")}</button>
          </section>
        </div>
        {error && <p className="error">{error}</p>}
        <p className="foot">{lang === "fr" ? <><a href="calculator.html">Calculateur de vente</a>, pour calculer une vente sans partie</> : <><a href="calculator.html">Sell calculator</a>, to work out a sale without a game</>}</p>
      </main>
    </div>
  );
}

function JoinForm({ id, onJoined }: { id: string; onJoined: (token: string) => void }) {
  const { t, lang } = useT();
  const [name, setName] = useState(() => localStorage.getItem("turnabout:name") ?? "");
  const [info, setInfo] = useState<{ phase: string; players: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<{ phase: string; players: string[] }>(`/games/${id}`).then(setInfo, (e) => setError(errorText(e, lang, t))); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const join = async () => {
    try {
      localStorage.setItem("turnabout:name", name);
      const r = await api<{ id: string; token: string }>(`/games/${id}/join`, { name });
      setToken(r.id, r.token);
      onJoined(r.token);
    } catch (e) { setError(errorText(e, lang, t)); }
  };
  return (
    <div className="home-room">
      <main className="home">
        <LangSwitch className="corner" />
        <h1>Turnabout Auction</h1>
        <p className="lede">{t("Game", "Partie")} {id}</p>
        {info && <p>{info.players.length ? t(`At the table: ${info.players.join(", ")}.`, `À la table : ${info.players.join(", ")}.`) : t("Nobody here yet.", "Personne pour l'instant.")}{info.phase !== "lobby" && t(" This game has started. Use the name you joined with to get your seat back.", " Cette partie a commencé. Utilisez le nom avec lequel vous l'avez rejointe pour retrouver votre place.")}</p>}
        <label className="field">{t("Your name", "Votre nom")} <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} /></label>
        <button className="btn primary big" disabled={!name.trim()} onClick={join}>{t("Take a seat", "Prendre place")}</button>
        {error && <p className="error">{error}</p>}
        <p className="foot"><a href="#/">{t("Back", "Retour")}</a></p>
      </main>
    </div>
  );
}

function GamePage({ id }: { id: string }) {
  const { t, lang, setLang } = useT();
  const [token, setTok] = useState(() => getToken(id));
  const { view, status, error, send } = useGame(id, token);
  useEffect(() => {
    if (status === "unknownSeat") { clearToken(id); setTok(null); }
  }, [status, id]);
  if (!token) return <JoinForm id={id} onJoined={setTok} />;
  if (!view) return <div className="home-room"><main className="home"><p className="lede">{status === "offline" ? t("Can't reach the game server. Retrying…", "Impossible de joindre le serveur de jeu. Nouvelle tentative…") : t("Connecting to the table…", "Connexion à la table…")}</p></main></div>;
  return <Table view={view} send={send} status={status} error={error ? pick(error, lang) : null} lang={lang} setLang={setLang} />;
}

function App() {
  const hash = useHash();
  const m = hash.match(/^#\/g\/([A-Za-z0-9]+)/);
  if (m) return <GamePage key={m[1]} id={m[1].toUpperCase()} />;
  return <Home />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>);
