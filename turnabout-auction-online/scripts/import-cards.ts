// Reads Joe's card notes (read-only) and writes data/cards.json + data/import-report.md.
// Usage: npm run import-cards            (paths from config.json)
//        npm run import-cards -- <vaultDir> [artDir]
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { handlerHashes } from "../src/cards/handlers/registry.js";
import { importCards, readVersion, reportMarkdown } from "../src/cards/importer.js";

const root = resolve(import.meta.dirname, "..");
const configPath = join(root, "config.json");
const config: { vaultDir?: string; artDir?: string } = existsSync(configPath)
  ? JSON.parse(readFileSync(configPath, "utf8"))
  : {};

const vaultDir = process.argv[2] ?? config.vaultDir;
const artDir = process.argv[3] ?? config.artDir;
if (!vaultDir) {
  console.error("Set vaultDir in config.json (copy config.example.json) or pass it as an argument.");
  process.exit(2);
}

const cardsDir = join(vaultDir, "Cards");
const version = readVersion(join(vaultDir, "Changelog.md"));
const result = importCards({ cardsDir, artDir, handlerHashes });

mkdirSync(join(root, "data"), { recursive: true });
writeFileSync(
  join(root, "data", "cards.json"),
  JSON.stringify({ version, importedAt: new Date().toISOString(), deck: result.deck, cards: result.cards }, null, 2) + "\n",
);
writeFileSync(join(root, "data", "import-report.md"), reportMarkdown(result, { cardsDir, version }) + "\n");

// Card renders used by the table (public/cards/<lang>/<card id>.png)
let artCopied = 0;
if (artDir) {
  for (const lang of ["en", "fr"] as const) {
    const out = join(root, "public", "cards", lang);
    if (existsSync(out)) for (const f of readdirSync(out)) rmSync(join(out, f));
    mkdirSync(out, { recursive: true });
    for (const c of result.cards) {
      if (!c.art[lang]) continue;
      copyFileSync(join(artDir, c.art[lang]!), join(out, `${c.id}.png`));
      artCopied++;
    }
  }
}

const errors = result.issues.filter((i) => i.level === "error").length;
const warnings = result.issues.length - errors;
console.log(`Version ${version ?? "?"}: ${result.cards.length} cards, ${errors} errors, ${warnings} warnings`);
for (const d of result.deck) console.log(`  ${d.era.padEnd(16)} ${String(d.cards).padStart(3)} cards  ${String(d.copies).padStart(3)} copies`);
if (artDir) console.log(`Copied ${artCopied} card images to public/cards`);
console.log("See data/import-report.md");
process.exit(errors ? 1 : 0);
