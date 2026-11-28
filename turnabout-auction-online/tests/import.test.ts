import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { importCards, readVersion } from "../src/cards/importer.js";
import { cardId, parseCard, parseKeywords, textHash } from "../src/cards/parse.js";

const fx = resolve(import.meta.dirname, "fixtures");
const cardsDir = join(fx, "vault", "Cards");

const note = (fields: Record<string, string | number>) =>
  `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${typeof v === "string" ? JSON.stringify(v) : v}`).join("\n")}\n---\n\n## Notes\n`;
const good = { order: 1, era: "Era A", set: "Set 1", base_value: 50, copies: 3, keyword: "", text: "Hi.", name_fr: "Salut", keyword_fr: "", text_fr: "Salut." };

describe("card ids", () => {
  it("match Joe's art file names", () => {
    expect(cardId("Cleopatra's Earring")).toBe("cleopatras_earring");
    expect(cardId("Hermes's Sandals")).toBe("hermess_sandals");
    expect(cardId("Commander's War Fan")).toBe("commanders_war_fan");
    expect(cardId("Midas's Coin")).toBe("midass_coin");
  });
});

describe("keywords", () => {
  it("parses several keywords", () => {
    expect(parseKeywords("Attachment: Any, Container: 1").keywords).toEqual([
      { kind: "Attachment", target: "Any" },
      { kind: "Container", size: 1 },
    ]);
  });
  it("rejects unknown keywords and bad sizes", () => {
    expect(parseKeywords("Sticky: 2").problems).toHaveLength(1);
    expect(parseKeywords("Container: two").problems).toHaveLength(1);
  });
});

describe("one card", () => {
  it("reads every field", () => {
    const { card, issues } = parseCard("Era A/Set 1/Gold Idol.md", note(good), {});
    expect(issues).toEqual([]);
    expect(card).toMatchObject({ id: "gold_idol", name: "Gold Idol", era: "Era A", set: "Set 1", baseValue: 50, copies: 3, status: "manual" });
  });
  it("handles Windows line endings", () => {
    const { card } = parseCard("Era A/Set 1/Gold Idol.md", note(good).replace(/\n/g, "\r\n"), {});
    expect(card?.text).toBe("Hi.");
  });
  it("flags a card whose folder doesn't match its era or set", () => {
    const { card, issues } = parseCard("Era A/Set 2/Gold Idol.md", note(good), {});
    expect(card).toBeNull();
    expect(issues[0].message).toMatch(/Set 2/);
  });
  it("flags missing copies and text", () => {
    const { card, issues } = parseCard("Era A/Set 1/Gold Idol.md", note({ ...good, copies: "", text: "" }), {});
    expect(card).toBeNull();
    expect(issues.map((i) => i.message).join(" ")).toMatch(/copies.*text|text.*copies/);
  });
  it("marks a card automated, then outdated when its text changes", () => {
    const hash = textHash("Hi.", "");
    expect(parseCard("Era A/Set 1/Gold Idol.md", note(good), { gold_idol: hash }).card?.status).toBe("automated");
    expect(parseCard("Era A/Set 1/Gold Idol.md", note({ ...good, text: "Hello." }), { gold_idol: hash }).card?.status).toBe("outdated");
  });
  it("ignores whitespace-only edits in the hash", () => {
    expect(textHash("Gain  20\nsell value.", "")).toBe(textHash("Gain 20 sell value.", ""));
  });
});

describe("whole folder", () => {
  const r = importCards({ cardsDir, artDir: join(fx, "art") });

  it("imports every card and totals the deck per Era", () => {
    expect(r.cards.map((c) => c.name)).toEqual(["Gold Idol", "Fox's Box", "Clip", "Copycat"]);
    expect(r.deck).toEqual([
      { era: "Era A", sets: ["Set 1", "Set 2", "Set 3"], cards: 3, copies: 9 },
      { era: "N/A", sets: ["N/A"], cards: 1, copies: 4 },
    ]);
    expect(r.issues.filter((i) => i.level === "error")).toEqual([]);
  });
  it("accepts an empty base value for the no-Era copier", () => {
    expect(r.cards.find((c) => c.name === "Copycat")?.baseValue).toBeNull();
  });
  it("links art and reports missing or orphan art", () => {
    expect(r.cards[0].art).toEqual({ en: "en/gold_idol.png", fr: "fr/gold_idol.png" });
    const msgs = r.issues.map((i) => i.message);
    expect(msgs).toContain("no en art (en/clip.png)");
    expect(msgs).toContain("en/old_card.png matches no card (renamed or removed?)");
  });
  it("reads the current version from the Changelog", () => {
    expect(readVersion(join(fx, "vault", "Changelog.md"))).toBe("0.3");
  });
});

// Runs against Joe's real vault when config.json points to it (skipped otherwise).
const configPath = resolve(import.meta.dirname, "..", "config.json");
const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {};
const vault: string | undefined = process.env.VAULT_DIR ?? config.vaultDir;
describe.skipIf(!vault || !existsSync(join(vault, "Cards")))("Joe's vault", () => {
  it("imports with no errors, and every Era has 3 Sets", () => {
    const r = importCards({ cardsDir: join(vault!, "Cards") });
    expect(r.issues.filter((i) => i.level === "error")).toEqual([]);
    expect(r.cards.length).toBeGreaterThan(0);
  });
});
