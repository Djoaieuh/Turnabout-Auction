import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parseCard } from "./parse.js";
import { NO_ERA, type Card, type ImportIssue, type ImportResult } from "./types.js";

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".")) continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (entry.toLowerCase().endsWith(".md")) out.push(p);
  }
  return out;
}

export interface ImportOptions {
  cardsDir: string;
  artDir?: string; // folder with en/ and fr/ subfolders of <card id>.png
  handlerHashes?: Record<string, string>;
}

export function importCards({ cardsDir, artDir, handlerHashes = {} }: ImportOptions): ImportResult {
  if (!existsSync(cardsDir)) throw new Error(`Card folder not found: ${cardsDir}`);
  const issues: ImportIssue[] = [];
  const cards: Card[] = [];

  for (const file of walk(cardsDir)) {
    const rel = relative(cardsDir, file).replace(/\\/g, "/");
    const res = parseCard(rel, readFileSync(file, "utf8"), handlerHashes);
    issues.push(...res.issues);
    if (res.card) cards.push(res.card);
  }

  // Duplicate names / ids
  const seen = new Map<string, string>();
  for (const c of cards) {
    const prev = seen.get(c.id);
    if (prev) issues.push({ level: "error", card: c.name, message: `same id "${c.id}" as ${prev}` });
    seen.set(c.id, c.source);
  }

  // Eras and Sets
  const eras = new Map<string, Set<string>>();
  for (const c of cards) {
    if (!eras.has(c.era)) eras.set(c.era, new Set());
    eras.get(c.era)!.add(c.set);
  }
  for (const [era, sets] of eras) {
    if (era !== NO_ERA && sets.size !== 3)
      issues.push({ level: "error", message: `Era "${era}" has ${sets.size} Sets (${[...sets].join(", ")}); every Era needs exactly 3` });
  }

  // Attachment targets must be Any, an Era or a Set
  const allSets = new Set(cards.map((c) => c.set));
  for (const c of cards)
    for (const k of c.keywords)
      if (k.kind === "Attachment" && k.target !== "Any" && !eras.has(k.target) && !allSets.has(k.target))
        issues.push({ level: "error", card: c.name, message: `Attachment target "${k.target}" is not Any, an Era or a Set` });

  // Art
  if (artDir) {
    for (const c of cards) {
      for (const lang of ["en", "fr"] as const) {
        const p = join(artDir, lang, `${c.id}.png`);
        if (existsSync(p)) c.art[lang] = `${lang}/${c.id}.png`;
        else issues.push({ level: "warning", card: c.name, message: `no ${lang} art (${lang}/${c.id}.png)` });
      }
    }
    const ids = new Set(cards.map((c) => c.id));
    for (const lang of ["en", "fr"]) {
      const d = join(artDir, lang);
      if (!existsSync(d)) continue;
      for (const f of readdirSync(d))
        if (f.endsWith(".png") && !ids.has(f.replace(/\.png$/, "")))
          issues.push({ level: "warning", message: `${lang}/${f} matches no card (renamed or removed?)` });
    }
  }

  // Outdated handlers for cards that no longer exist
  for (const id of Object.keys(handlerHashes))
    if (!seen.has(id)) issues.push({ level: "warning", message: `handler "${id}" matches no card (renamed or removed?)` });

  cards.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  const deck = [...eras.entries()]
    .map(([era, sets]) => {
      const inEra = cards.filter((c) => c.era === era);
      return { era, sets: [...sets].sort(), cards: inEra.length, copies: inEra.reduce((s, c) => s + c.copies, 0) };
    })
    .sort((a, b) => (a.era === NO_ERA ? 1 : b.era === NO_ERA ? -1 : a.era.localeCompare(b.era)));

  return { cards, issues, deck };
}

export function reportMarkdown(r: ImportResult, meta: { cardsDir: string; version: string | null }): string {
  const errors = r.issues.filter((i) => i.level === "error");
  const warnings = r.issues.filter((i) => i.level === "warning");
  const line = (i: ImportIssue) => `- ${i.card ? `**${i.card}**: ` : ""}${i.message}`;
  const by = (s: Card["status"]) => r.cards.filter((c) => c.status === s);
  const out = [
    `# Card import report`,
    ``,
    `Source: \`${meta.cardsDir}\`  `,
    `Game version (Changelog): ${meta.version ?? "not found"}  `,
    `Cards imported: ${r.cards.length} · Errors: ${errors.length} · Warnings: ${warnings.length}`,
    ``,
    `## Deck`,
    ``,
    `| Era | Sets | Cards | Copies |`,
    `|---|---|---|---|`,
    ...r.deck.map((d) => `| ${d.era} | ${d.sets.join(", ")} | ${d.cards} | ${d.copies} |`),
    ``,
    `## Errors`,
    ``,
    ...(errors.length ? errors.map(line) : ["None."]),
    ``,
    `## Warnings`,
    ``,
    ...(warnings.length ? warnings.map(line) : ["None."]),
    ``,
    `## Card status`,
    ``,
    `Automated: ${by("automated").length} · Manual: ${by("manual").length} · Outdated: ${by("outdated").length}`,
    ``,
    ...(by("outdated").length ? [`Outdated (text changed since the handler was written):`, ...by("outdated").map((c) => `- ${c.name}`), ``] : []),
  ];
  return out.join("\n");
}

/** First "## x.y" heading in the Changelog. */
export function readVersion(changelogPath: string): string | null {
  if (!existsSync(changelogPath)) return null;
  const m = readFileSync(changelogPath, "utf8").match(/^## (\d+\.\d+)/m);
  return m ? m[1] : null;
}
