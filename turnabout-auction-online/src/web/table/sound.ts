// Small sound effects, made in the browser with the Web Audio API: no audio files to load.
// play("offer") and so on; the player can turn sound off (remembered in this browser).
import { useEffect, useRef, useState } from "react";
import type { PlayerView } from "../../game/types.js";

export type SoundName = "tick" | "phase" | "turn" | "offer" | "trade" | "declined" | "reveal" | "gold" | "chat" | "error" | "win";

const KEY = "turnabout:sound";
let enabled = (() => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } })();
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const listeners = new Set<(on: boolean) => void>();

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
// Browsers only allow sound after the person has clicked or typed something on the page
if (typeof window !== "undefined") {
  const unlock = () => { audio(); window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

/** One note: frequency (Hz), start and length (s, from now), wave, loudness; optional slide to another frequency. */
function tone(c: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, gain: number, slideTo?: number) {
  const t = c.currentTime + start;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.02);
}
/** A short burst of filtered noise (cards sliding). */
function swish(c: AudioContext, start: number, dur: number, gain: number, from: number, to: number) {
  const t = c.currentTime + start;
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master!);
  src.start(t);
}

const SOUNDS: Record<SoundName, (c: AudioContext) => void> = {
  // a card picked or put back
  tick: (c) => tone(c, 1300, 0, 0.04, "triangle", 0.07),
  // the phase changed
  phase: (c) => { tone(c, 659, 0, 0.22, "sine", 0.14); tone(c, 988, 0.09, 0.3, "sine", 0.11); },
  // a new turn starts
  turn: (c) => { swish(c, 0, 0.25, 0.12, 900, 3000); [523, 659, 784].forEach((f, k) => tone(c, f, 0.08 + k * 0.09, 0.3, "sine", 0.12)); },
  // someone sent you an offer
  offer: (c) => { tone(c, 880, 0, 0.5, "sine", 0.16); tone(c, 1760, 0, 0.25, "sine", 0.04); tone(c, 1175, 0.13, 0.55, "sine", 0.14); },
  // a trade went through
  trade: (c) => { tone(c, 1568, 0, 0.09, "square", 0.035); tone(c, 2093, 0.07, 0.3, "square", 0.03); },
  // your offer was declined
  declined: (c) => { tone(c, 392, 0, 0.16, "triangle", 0.13); tone(c, 294, 0.13, 0.3, "triangle", 0.11); },
  // the sales are unveiled
  reveal: (c) => { swish(c, 0, 0.45, 0.18, 400, 4000); tone(c, 196, 0.05, 0.5, "sine", 0.18, 98); tone(c, 784, 0.3, 0.45, "sine", 0.08); },
  // you were paid
  gold: (c) => [0, 0.07, 0.13, 0.2, 0.26].forEach((s, k) => { tone(c, 1900 + k * 140, s, 0.12, "square", 0.025); tone(c, 3800 + k * 280, s, 0.06, "sine", 0.02); }),
  // a chat message from someone else
  chat: (c) => tone(c, 900, 0, 0.08, "sine", 0.1, 1350),
  // the server refused an action
  error: (c) => { tone(c, 150, 0, 0.12, "sawtooth", 0.05); tone(c, 150, 0.15, 0.14, "sawtooth", 0.05); },
  // the game is over
  win: (c) => {
    [523, 659, 784].forEach((f, k) => tone(c, f, k * 0.12, 0.2, "triangle", 0.12));
    [523, 659, 784, 1047].forEach((f) => tone(c, f, 0.38, 0.9, "triangle", 0.08));
  },
};

export function play(name: SoundName, delay = 0) {
  if (!enabled) return;
  (globalThis as { __soundLog?: string[] }).__soundLog?.push(name); // for the browser tests
  const c = audio();
  if (!c || !master || c.state !== "running") return;
  if (delay) setTimeout(() => SOUNDS[name](c), delay);
  else SOUNDS[name](c);
}

export function soundOn() { return enabled; }
export function setSoundOn(on: boolean) {
  enabled = on;
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* private mode */ }
  listeners.forEach((f) => f(on));
  if (on) { audio(); play("tick"); }
}
export function useSoundOn(): [boolean, (on: boolean) => void] {
  const [on, set] = useState(enabled);
  useEffect(() => { listeners.add(set); return () => { listeners.delete(set); }; }, []);
  return [on, setSoundOn];
}

/** Plays the sounds for what changed between two states of the game. */
export function useGameSounds(view: PlayerView) {
  const prev = useRef<PlayerView | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = view;
    if (!p || p.id !== view.id) return; // first state after opening the page: nothing happened yet
    const me = view.me;
    const watching = view.spectating;
    let played = false;
    const once = (s: SoundName, delay = 0) => { play(s, delay); played = true; };

    // trades and offers (yours only)
    if (!watching) {
      const before = new Map(p.offers.map((o) => [o.id, o.status]));
      for (const o of view.offers) {
        const was = before.get(o.id);
        if (o.status === "open" && !was && o.to === me) once("offer");
        if (was === "open" && o.status === "accepted") once("trade");
        if (was === "open" && o.status === "declined" && o.from === me) once("declined");
      }
    }
    // gold you received when the sale was paid
    const paid = !watching && p.phase === "results" && view.phase !== "results" && view.mine.gold > p.mine.gold;
    if (paid) once("gold");

    if (p.phase !== view.phase) {
      if (view.phase === "finished") once("win", paid ? 400 : 0);
      else if (view.phase === "results") once("reveal");
      else if (view.turn !== p.turn) once("turn", paid ? 450 : 0);
      else if (view.phase !== "lobby") once("phase");
    }

    // chat from the others
    const lastN = p.log.length ? p.log[p.log.length - 1].n : -1;
    if (!played && view.log.some((e) => e.n > lastN && e.kind === "chat" && e.seat !== me)) play("chat");
  }, [view]);
}
