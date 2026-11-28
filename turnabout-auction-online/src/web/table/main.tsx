import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { version, type Lang } from "../shared.js";
import { Card } from "./cards.js";
import { api, clearToken, getToken, setToken, useGame } from "./net.js";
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

function useLang(): [Lang, (l: Lang) => void] {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem("turnabout:lang") as Lang) ?? "en");
  return [lang, (l) => { localStorage.setItem("turnabout:lang", l); setLang(l); }];
}

function Home() {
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
    } catch (e) { setError((e as Error).message); }
  };
  const join = async () => {
    try {
      remember();
      const id = code.trim().toUpperCase();
      const r = await api<{ id: string; token: string }>(`/games/${id}/join`, { name });
      setToken(r.id, r.token);
      location.hash = `#/g/${r.id}`;
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="home-room">
      <main className="home">
        <h1>Turnabout Auction</h1>
        <p className="lede">Buy, bluff and sell treasures from across the ages. Cards version {version ?? "?"}.</p>
        <div className="home-fan">
          <Card id="victors_crown" uid="h1" lang="en" size="l" />
          <Card id="lens_of_ra" uid="h2" lang="en" size="l" />
          <Card id="treasure_map_part" uid="h3" lang="en" size="l" />
        </div>
        <label className="field">Your name <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="e.g. Djo" /></label>
        <div className="home-actions">
          <section>
            <h2>New game</h2>
            <button className="brass" disabled={!name.trim()} onClick={create}>Create a game</button>
            <span className="quiet small">You get a link to send to the others.</span>
          </section>
          <section>
            <h2>Join a game</h2>
            <input className="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" maxLength={8} aria-label="Game code" />
            <button className="brass" disabled={!name.trim() || !code.trim()} onClick={join}>Join</button>
          </section>
        </div>
        {error && <p className="error">{error}</p>}
        <p className="foot"><a href="calculator.html">Sell calculator</a>, to work out a sale without a game</p>
      </main>
    </div>
  );
}

function JoinForm({ id, onJoined }: { id: string; onJoined: (token: string) => void }) {
  const [name, setName] = useState(() => localStorage.getItem("turnabout:name") ?? "");
  const [info, setInfo] = useState<{ phase: string; players: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<{ phase: string; players: string[] }>(`/games/${id}`).then(setInfo, (e) => setError(e.message)); }, [id]);
  const join = async () => {
    try {
      localStorage.setItem("turnabout:name", name);
      const r = await api<{ id: string; token: string }>(`/games/${id}/join`, { name });
      setToken(r.id, r.token);
      onJoined(r.token);
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <div className="home-room">
      <main className="home">
        <h1>Turnabout Auction</h1>
        <p className="lede">Game {id}</p>
        {info && <p>{info.players.length ? `At the table: ${info.players.join(", ")}.` : "Nobody here yet."}{info.phase !== "lobby" && " This game has started. Use the name you joined with to get your seat back."}</p>}
        <label className="field">Your name <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} /></label>
        <button className="brass big" disabled={!name.trim()} onClick={join}>Take a seat</button>
        {error && <p className="error">{error}</p>}
        <p className="foot"><a href="#/">Back</a></p>
      </main>
    </div>
  );
}

function GamePage({ id, lang, setLang }: { id: string; lang: Lang; setLang: (l: Lang) => void }) {
  const [token, setTok] = useState(() => getToken(id));
  const { view, status, error, send } = useGame(id, token);
  useEffect(() => {
    if (status === "unknownSeat") { clearToken(id); setTok(null); }
  }, [status, id]);
  if (!token) return <JoinForm id={id} onJoined={setTok} />;
  if (!view) return <div className="home-room"><main className="home"><p className="lede">{status === "offline" ? "Can't reach the game server. Retrying…" : "Connecting to the table…"}</p></main></div>;
  return <Table view={view} send={send} status={status} error={error} lang={lang} setLang={setLang} />;
}

function App() {
  const hash = useHash();
  const [lang, setLang] = useLang();
  const m = hash.match(/^#\/g\/([A-Za-z0-9]+)/);
  if (m) return <GamePage key={m[1]} id={m[1].toUpperCase()} lang={lang} setLang={setLang} />;
  return <Home />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
