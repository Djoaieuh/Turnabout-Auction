import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";
import { NO_ERA, type Card, type ImportIssue, type Keyword } from "./types.js";

/** "Cleopatra's Earring" -> "cleopatras_earring" (matches Joe's art file names). */
export function cardId(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function textHash(text: string, keyword: string): string {
  const norm = (s: string) => s.replace(/\r/g, "").replace(/\s+/g, " ").trim();
  return createHash("sha256").update(`${norm(text)}\n${norm(keyword)}`).digest("hex").slice(0, 12);
}

/** Splits the frontmatter block off a note. Returns null if the note has none. */
export function frontmatter(source: string): Record<string, unknown> | null {
  const m = source.replace(/^﻿/, "").replace(/\r/g, "").match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const data = parseYaml(m[1]);
  return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
}

export function parseKeywords(raw: string): { keywords: Keyword[]; problems: string[] } {
  const keywords: Keyword[] = [];
  const problems: string[] = [];
  if (!raw.trim()) return { keywords, problems };
  for (const part of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
    const pr = part.match(/^Priorit(?:y|é)\s*([+\-−–])\s*(\d+)$/);
    if (pr) {
      const value = Number(pr[2]) * (pr[1] === "+" ? 1 : -1);
      if (value === 0) problems.push(`"${part}": Priority can't be 0`);
      else keywords.push({ kind: "Priority", value });
      continue;
    }
    const m = part.match(/^(Attachment|Container)\s*:\s*(.+)$/);
    if (!m) {
      problems.push(`unknown keyword "${part}"`);
      continue;
    }
    if (m[1] === "Attachment") keywords.push({ kind: "Attachment", target: m[2].trim() });
    else {
      const size = Number(m[2]);
      if (!Number.isInteger(size) || size < 1) problems.push(`"${part}": Container needs a whole number`);
      else keywords.push({ kind: "Container", size });
    }
  }
  return { keywords, problems };
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();

function int(v: unknown): number | null {
  if (v === null || v === undefined || str(v) === "" || str(v).toUpperCase() === "N/A") return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}

/**
 * Turns one card note into a Card.
 * `relPath` is the note's path inside the card folder, e.g. "Egyptian/Cleopatra/Cleopatra's Crown.md".
 */
export function parseCard(
  relPath: string,
  source: string,
  handlerHashes: Record<string, string>,
): { card: Card | null; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const parts = relPath.replace(/\\/g, "/").split("/");
  const name = parts[parts.length - 1].replace(/\.md$/i, "");
  const err = (message: string) => issues.push({ level: "error", card: name, message });
  const warn = (message: string) => issues.push({ level: "warning", card: name, message });

  const fm = frontmatter(source);
  if (!fm) {
    err("no frontmatter");
    return { card: null, issues };
  }

  const era = str(fm.era);
  const set = str(fm.set);
  if (!era) err("missing era");
  if (!set) err("missing set");

  // Folder layout: <Era>/<Set>/<Card>.md, or No Era/<Card>.md
  if (parts[0] === "No Era") {
    if (era !== NO_ERA || set !== NO_ERA) err(`is in "No Era" but has era "${era}" and set "${set}"`);
  } else if (parts.length !== 3) {
    err(`should be at <Era>/<Set>/<Card>.md, found "${relPath}"`);
  } else {
    if (parts[0] !== era) err(`is in the "${parts[0]}" folder but its era is "${era}"`);
    if (parts[1] !== set) err(`is in the "${parts[1]}" folder but its set is "${set}"`);
  }

  const baseValue = int(fm.base_value);
  if (Number.isNaN(baseValue)) err(`base_value "${str(fm.base_value)}" is not a whole number`);
  else if (baseValue === null && name !== "Convincing Forgery") warn("base_value is empty (N/A)");

  const copies = int(fm.copies);
  if (copies === null || Number.isNaN(copies) || copies < 1) err(`copies "${str(fm.copies)}" must be 1 or more`);

  const order = int(fm.order);
  if (order === null || Number.isNaN(order)) warn("missing order");

  const text = str(fm.text);
  if (!text) err("missing text");
  const keywordRaw = str(fm.keyword);
  const { keywords, problems } = parseKeywords(keywordRaw);
  problems.forEach(err);
  if (/^(Attachment|Container)\s*:/.test(text)) warn("text starts with a keyword; it belongs in the keyword field");

  const fr = { name: str(fm.name_fr), keyword: str(fm.keyword_fr), text: str(fm.text_fr) };
  if (!fr.name) warn("missing name_fr");
  if (!fr.text) warn("missing text_fr");
  if (keywordRaw && !fr.keyword) warn("has a keyword but no keyword_fr");

  const id = cardId(name);
  const hash = textHash(text, keywordRaw);
  const expected = handlerHashes[id];
  const status: Card["status"] = expected === undefined ? "manual" : expected === hash ? "automated" : "outdated";

  if (issues.some((i) => i.level === "error")) return { card: null, issues };

  return {
    card: {
      id,
      name,
      order: order && !Number.isNaN(order) ? order : 0,
      era,
      set,
      baseValue: baseValue as number | null,
      copies: copies as number,
      keywordRaw,
      keywords,
      text,
      fr,
      textHash: hash,
      status,
      art: { en: null, fr: null },
      source: parts.join("/"),
    },
    issues,
  };
}
