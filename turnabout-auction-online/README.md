# Turnabout Auction Online

A browser table for Turnabout Auction: shared deck, hidden reserves, gold, phases, a sell calculator with readable breakdowns, and a record of every game. Built from the spec "Turnabout Auction Online: Build Spec".

**Joe's vault is only ever read.** The card notes, rulebook and changelog in the vault are the source of truth; this repository imports them.

## Status

| # | Milestone | State |
|---|---|---|
| 1 | Card import | Done |
| 2 | Sell calculator | Done: rules engine and calculator page |
| 3 | Online table | Works on one computer; putting it online is next |
| 4 | Trading | |
| 5 | Records and stats | |
| 6 | Effects outside the sale | |

## Setup

Needs Node 20 or later.

```
npm install
copy config.example.json config.json     (Windows; use cp elsewhere)
```

`config.json` points to two folders on your computer:

- `vaultDir`: the live vault, `Documents\Turnabout Auction`: the confirmed version of the game. `Documents\Turnabout Auction - SANDBOX` is where Joe drafts changes before confirming them; the game never reads it.
- `artDir`: the card renders, with `en/` and `fr/` subfolders of `<card_id>.png`.

## Re-importing cards after an edit

```
npm run import-cards
```

This reads `<vaultDir>/Cards/<Era>/<Set>/<Card>.md` and writes:

- `data/cards.json`: every card, plus the game version (the first `## x.y` heading in `Changelog.md`) and the deck size per Era.
- `data/import-report.md`: errors, warnings, deck sizes and the status of each card.

It stops with an error if a card has a missing or invalid field, sits in a folder that doesn't match its era or set, has an unknown keyword or an Attachment target that isn't Any, an Era or a Set, or if an Era doesn't have exactly 3 Sets. It warns about missing French text, missing art, and art or handlers that no longer match a card (usually a rename).

Card ids come from the English name (`Cleopatra's Earring` → `cleopatras_earring`), the same names as the art files.

## Playing at the online table

```
npm install
npm run import-cards
npm start
```

`npm run import-cards` also copies your card renders (from `artDir` in `config.json`) into `public/cards`, so run it again whenever you regenerate the cards. `npm start` first copies any missing or changed card renders from `artDir` (the same step on its own: `npm run sync-art`), then builds the page and starts the game server on http://localhost:8080. Open it, type your name and create a game; send the invite link to the others. On one computer you can test with several browser windows (use a private window for each extra player, since your seat is remembered per browser).

To play with friends elsewhere, the server has to be on the internet: see *Hosting* (coming next).

**How a game goes**

1. **Lobby:** everyone joins from the invite link with a name. The creator ticks one more Era than there are players and starts.
Every phase ends the same way: each player presses **Ready** (next to their name plate); pressing it again takes it back until everyone is ready. Hover over any card to see it large.

2. **Draw:** your new cards appear in the middle of the table. Click the ones to hide in your reserve (up to 4), then Ready. Nobody's cards land on the table until everyone is ready.
3. **Trade:** talk on Discord. Hand over cards and gold with **Tools** (top right): give a card face up or face down, give gold. Hover a reserve card and press Reveal to put it on display.
4. **Sell:** click cards in your hand to put them up for sale in the middle. Click a card in your sale to store or attach cards, choose what a Forgery copies, or take it back. Choices made *before unveiling* (Obsidian Dagger, Torch of the Last Day, Yin-Yang Medallion) appear under your sale; only you see them, and set-aside cards are marked in your hand. Nobody sees your sale until everyone is ready.
5. **Results (the unveiling):** every sale is shown with a value on each card; hover a card for its breakdown. Open your sale to answer what the unveiling asks (what you destroy for each Eye of Ra, the order of your own *On unveiling* effects, a Lens of Ra tie) and your "of your choice" decisions, check the numbers, then Ready. When everyone is, gold is paid, *After the sale* effects happen, sold cards go to the discard pile and the next turn starts.

After turn 5 the standings and winner are shown.

**Not automated yet** (use Tools; each use goes in the log with your reason):

- Trades and the First Trade Commission (milestone 4). For now: give cards and gold by hand, take the commission from the bank with *Take or pay gold*, and tick the trade facts in your sale.
- Effects outside the sale (milestone 6): Mummy's Mask being destroyed on display, Mummy's Sarcophagus, Cursed Scepter, Necklace of Quetzalcoatl, Dionysus's Wine Cup, Shadow Double, Omen Stone, Spymaster's Mirror, Shadow Purse and Sealed Treasure Chest. The log reminds you of next-turn effects after each sale.

**Seats:** your browser remembers your seat. If you open the game somewhere else, type the same name to get your seat back. (Anyone who knows your name and the game code could do the same; fine among friends.)

**Saved games:** the server saves every game to `games/` after each move, so a restart doesn't lose anything.

## Putting the game online (free: Render + Neon)

The server runs on Render's free plan; the saved games live in a free Neon Postgres database, because Render's free plan wipes its disk whenever the server sleeps or restarts. With `DATABASE_URL` set, the server saves every game (and every finished game) there instead of in `games/`. Without it, nothing changes: your PC keeps using `games/`.

1. **Neon** (neon.com, free, no card): create a project in the region closest to your players (Frankfurt), then copy its connection string (`postgresql://…`). Nothing else to set up: the server creates its two tables the first time.
2. **Render** (render.com, free): New → Web Service → connect GitHub → pick the `Turnabout-Auction` repo, then:
   - Root Directory: `turnabout-auction-online`
   - Runtime: Node · Region: Frankfurt · Instance type: Free
   - Build Command: `npm ci && npm run build`
   - Start Command: `npm run serve`
   - Environment variable: `DATABASE_URL` = the Neon connection string
3. Render gives the game an address like `https://turnabout-auction.onrender.com`. Send that to your friends. Every push to `main` redeploys it.

After 15 minutes with nobody on it, the free server sleeps; the next visitor waits about a minute while it wakes. Games are never lost.

**Your game data from the online server:** put the same connection string in `config.json` as `"databaseUrl"` (that file stays on your PC, never on GitHub) and run `npm run export-games`. It writes the spreadsheets for every finished online game to `analytics/`.

## Game data for analysis

When a game ends, every player can click **Download game data** (on the winner screen or in the game record). It downloads a zip with:

- `game.json`: the whole game. Players, final standings, gold after each turn, the log in English and French, and every event with card ids, including hidden information such as face-down cards in trades.
- CSV tables with the same data: `games`, `players`, `turns`, `sales` (one row per artefact sold, with its base and final value and where every bonus came from), `draws`, `trades`, `offers` (accepted, declined, countered, withdrawn or cancelled, and how long they stayed open), `abilities`, `manual`, `events` and `log`. `README.txt` in the zip explains each one.

The download only works once the game is over, because it shows everyone's hidden cards.

The server also keeps every finished game in `games/finished` (one JSON file per game, kept even after Play again). To get every finished game in one set of tables:

```
npm run export-games
```

This writes the CSV tables to `analytics/`. Each row starts with the game's code, so you can compare games in one spreadsheet or script. Games from before this feature have no structured events, so they aren't in `games/finished`.

## The sell calculator page

Open http://localhost:8080/calculator.html after `npm start` (or http://localhost:5173/calculator.html with `npm run dev`). Add the artefacts a player sells, store and attach cards inside them, choose what a Convincing Forgery copies, add what they kept in hand, and fill in the turn facts (gold, first trade, trades, Map Pieces sold on earlier turns). Each card shows its sell value and the line that explains it; the result panel shows the total, gold from other effects, destroyed cards and next-turn effects.

- Add more players only when their sales matter (Victor's Crown, Champion's Chariot, Sun Disk, Crown of Ra, Lens of Ra, Eye of Ra, Spear of Mercy, Midas's Coin).
- "Copy link to this sale" puts the whole sale in the address, so you can send it to someone or keep it as a test case.
- Card names and texts switch to French with "Cards in"; the rest of the page is English for now.
- `npm run build` makes a static site in `dist/` (both pages).

## The sell calculator (rules engine)

`src/engine/sell.ts` works out every player's sale at once, following the rulebook and `docs/rulings.md`:

1. Build each sale: stored and attached artefacts, Convincing Forgery copies, and which artefacts lost their effects (Hollow Statue, Mask of Silence).
2. Before unveiling: artefacts set aside from the hand (Obsidian Dagger, Torch of the Last Day) leave it; the Yin-Yang Medallion swaps base values.
3. On unveiling: Eye of Ra first, for every player; then each player's own *On unveiling* effects (Obsidian Skull) in the order they chose; then the set-aside artefacts are destroyed (they go back to the hand if the card that set them aside was destroyed).
4. Base value changes (Serpent Locket).
5. Every "If" on every card is read, once the unveiling is over (for Tablet of the Oracle and Golden Daruma).
6. Flat bonuses and penalties (each one a separate gain; Cleopatra's Jewelry Box reacts to them), then multipliers, then the sale's gold (Serpent's Eye caps it).
7. After the sale, reading gold once everyone is paid: Spear of Mercy, Emperor's Sealed Urn. Then next-turn effects.

Each artefact comes out with a readable line, e.g. `Base 50, +20 from Sun Disk, +30 from Sun Disk, ×3 from Lens of Ra, ×2 from Crown of Ra = 600`. "Of your choice" answers are passed in; any that are missing are listed as prompts. Next-turn effects (Sarcophagus, Cursed Scepter, Necklace of Quetzalcoatl…) are listed for the next draw.

One handler per card lives in `src/engine/handlers.ts`. Trading-phase cards (Shadow Double, Omen Stone, Spymaster's Mirror, Shadow Purse, Sealed Treasure Chest) have no effect in a sale.

### Card status: automated, manual, outdated

Each card's English text and keyword are hashed. Each handler records the hash of the text it was written for, in `src/engine/written-for.ts`. If the card changes, the hashes differ and the card is reported as **outdated**. It stays playable: its effect is entered by hand in the calculator until the handler is updated. Cards with no handler are **manual**.

## Card art

The table shows Joe's finished card renders from the `cards` folder (`artDir` in `config.json`: `cards/en` and `cards/fr`). `cards-wip` is for testing and sandbox work and is never used. `npm start` copies any missing or changed renders into `public/cards` first. If a card has no render, the table draws a plain card face from `cards.json` at the same proportions.

## Tests

```
npm test
```

`tests/sell.test.ts` holds the 11 sample sales Joe checked (three of them recomputed for 0.2, noted in the file), the rulebook examples, the rulings and the 0.2 changes. It reads `data/cards.json`, so after a card edit, re-import first: a test that then fails points at a card whose handler needs updating. `tests/import.test.ts` uses small invented cards in `tests/fixtures`. When `config.json` (or the `VAULT_DIR` environment variable) points to the vault, one more test imports the real cards and checks there are no errors.

Joe's rulings for the calculator are in `docs/rulings.md`. Game records from before 0.1 are not used as test data.
