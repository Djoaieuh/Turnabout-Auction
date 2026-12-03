// Copies the card renders the table shows (public/cards/<lang>/<card id>.png) from the art folder
// in config.json, so the table never falls back to text cards. Runs before every `npm start`.
// Only copies what's missing or changed; never touches the art folder itself.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const configPath = join(root, "config.json");
const config: { artDir?: string } = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {};
const data: { cards: { id: string; art: Partial<Record<"en" | "fr", string>> }[] } = JSON.parse(readFileSync(join(root, "data", "cards.json"), "utf8"));

let copied = 0, have = 0;
const missing: string[] = [];
for (const lang of ["en", "fr"] as const) {
  const out = join(root, "public", "cards", lang);
  mkdirSync(out, { recursive: true });
  for (const c of data.cards) {
    const to = join(out, `${c.id}.png`);
    const rel = c.art[lang];
    const from = config.artDir && rel ? join(config.artDir, rel) : null;
    if (from && existsSync(from)) {
      const s = statSync(from);
      if (!existsSync(to) || statSync(to).size !== s.size || statSync(to).mtimeMs < s.mtimeMs) { copyFileSync(from, to); copied++; }
      else have++;
    } else if (existsSync(to)) have++;
    else missing.push(`${lang}/${c.id}`);
  }
}
console.log(`Card images: ${copied} copied, ${have} up to date${missing.length ? `, ${missing.length} missing` : ""}.`);
if (missing.length) {
  console.warn(`No image for: ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? "…" : ""}`);
  console.warn(config.artDir ? `Looked in ${config.artDir} (artDir in config.json).` : "Set artDir in config.json to the folder with the en/ and fr/ card renders.");
}
