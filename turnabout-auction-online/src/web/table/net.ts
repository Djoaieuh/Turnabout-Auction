import { useEffect, useRef, useState } from "react";
import type { Action, PlayerView } from "../../game/types.js";

// Where the game server is. Same address as the page by default (npm start, npm run dev);
// set VITE_SERVER_URL when the page is hosted elsewhere (GitHub Pages).
const SERVER = ((import.meta.env.VITE_SERVER_URL as string | undefined) ?? location.origin).replace(/\/$/, "");
const WS_URL = `${SERVER.replace(/^http/, "ws")}/ws`;

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${SERVER}/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Server error (${res.status})`);
  return data as T;
}

const key = (id: string) => `turnabout:${id}`;
export const getToken = (id: string) => localStorage.getItem(key(id));
export const setToken = (id: string, token: string) => localStorage.setItem(key(id), token);
export const clearToken = (id: string) => localStorage.removeItem(key(id));

export type Status = "connecting" | "online" | "offline" | "unknownSeat";

/** Keeps a WebSocket open to the game, reconnecting after drops. */
export function useGame(id: string, token: string | null) {
  const [view, setView] = useState<PlayerView | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [error, setError] = useState<string | null>(null);
  const ws = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!token) return;
    let closed = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      setStatus("connecting");
      const s = new WebSocket(WS_URL);
      ws.current = s;
      s.onopen = () => { retry = 0; s.send(JSON.stringify({ t: "hello", game: id, token })); };
      s.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.t === "state") { setView(msg.view); setStatus("online"); }
        if (msg.t === "error") { setError(msg.message); setTimeout(() => setError(null), 5000); }
        if (msg.t === "unknownSeat") { setStatus("unknownSeat"); closed = true; s.close(); }
      };
      s.onclose = () => {
        if (closed) return;
        setStatus("offline");
        timer = setTimeout(connect, Math.min(10_000, 500 * 2 ** retry++));
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws.current?.close(); };
  }, [id, token]);

  const send = (action: Action) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ t: "act", action }));
    else setError("Not connected. Reconnecting…");
  };
  return { view, status, error, send };
}
