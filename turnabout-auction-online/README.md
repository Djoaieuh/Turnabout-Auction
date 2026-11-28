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

- `vaultDir`: the 0.1 vault, `Documents\Turnabout Auction - SANDBOX`. **Not** `Documents\Turnabout Auction`, which is pre-0.1.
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

`npm run import-cards` also copies your card renders (from `artDir` in `config.json`) into `public/cards`, so run it again whenever you regenerate the cards. `npm start` builds the page and starts the game server on http://localhost:8080. Open it, type your name and create a game; send the invite link to the others. On one computer you can test with several browser windows (use a private window for each extra player, since your seat is remembered per browser).

To play with friends elsewhere, the server has to be on the internet: see *Hosting* (coming next).

**How a game goes**

1. **Lobby:** everyone joins from the invite link with a name. The creator ticks one more Era than there are players and starts.
Every phase ends the same way: each player presses **Ready** (next to their name plate); pressing it again takes it back until everyone is ready. Hover over any card to see it large.

2. **Draw:** your new cards appear in the middle of the table. Click the ones to hide in your reserve (up to 4), then Ready. Nobody's cards land on the table until everyone is ready.
3. **Trade:** talk on Discord. Hand over cards and gold with **Tools** (top right): give a card face up or face down, give gold. Hover a reserve card and press Reveal to put it on display.
4. **Sell:** click cards in your hand to put them up for sale in the middle. Click a card in your sale to store or attach cards, choose what a Forgery copies, or take it back. Tick the trade facts (first trade, who you traded with, how many trades). Nobody sees your sale until everyone is ready.
5. **Results:** every sale is shown with a value on each card; hover a card for its breakdown. Make your "of your choice" decisions under your sale, check the numbers, then Ready. When everyone is, gold is paid, sold cards go to the discard pile and the next turn starts.

After turn 5 the standings and winner are shown.

**Not automated yet** (use Tools; each use goes in the log with your reason):

- Trades and the First Trade Commission (milestone 4). For now: give cards and gold by hand, take the commission from the bank with *Take or pay gold*, and tick the trade facts in your sale.
- Effects outside the sale (milestone 6): Mummy's Mask being destroyed on display, Mummy's Sarcophagus, Cursed Scepter, Rising Sun Amulet, Jade Necklace, Wine Jug, Smoke Bomb, Omen Stone, Grappling Hook, Shadow Purse and Sealed Treasure Chest. The log reminds you of next-turn effects after each sale.

**Seats:** your browser remembers your seat. If you open the game somewhere else, type the same name to get your seat back. (Anyone who knows your name and the game code could do the same; fine among friends.)

**Saved games:** the server saves every game to `games/` after each move, so a restart doesn't lose anything.

## The sell calculator page

Open http://localhost:8080/calculator.html after `npm start` (or http://localhost:5173/calculator.html with `npm run dev`). Add the artefacts a player sells, store and attach cards inside them, choose what a Convincing Forgery copies, add what they kept in hand, and fill in the turn facts (gold, first trade, trades, Map Parts sold before). Each card shows its sell value and the line that explains it; the result panel shows the total, gold from other effects, destroyed cards and next-turn effects.

- Add more players only when their sales matter (Victor's Crown, Racing Chariot, Sun Disk, Crown of Ra, Lens of Ra, Altar of Ra, Spear of Mercy, Midas's Coin).
- "Copy link to this sale" puts the whole sale in the address, so you can send it to someone or keep it as a test case.
- Card names and texts switch to French with "Cards in"; the rest of the page is English for now.
- `npm run build` makes a static site in `dist/` (both pages).

## The sell calculator (rules engine)

`src/engine/sell.ts` works out every player's sale at once, following the rulebook and `docs/rulings.md`:

1. Build each sale: stored and attached artefacts, Convincing Forgery copies, and which artefacts lost their effects (Smuggling Crate, Mask of Silence).
2. Destroy effects (Obsidian Dagger, Ceremonial Torch, Obsidian Skull, Altar of Ra).
3. Base value changes (Balancing Stones, then Serpent Locket).
4. Every "If" on every card is read, for Golden Contract and Daruma Doll.
5. Flat bonuses and penalties, then multipliers, then gold effects (Serpent's Eye cap, Lens of Ra, Spear of Mercy, Sealed Urn).

Each artefact comes out with a readable line, e.g. `Base 20, +40 from Sun Disk, −10 from Lens of Ra, ×2 from Cleopatra's Jewelry Box, ×2 from Crown of Ra = 200`. "Of your choice" answers are passed in; any that are missing are listed as prompts. Next-turn effects (Sarcophagus, Cursed Scepter, Jade Necklace…) are listed for the next draw.

One handler per card lives in `src/engine/handlers.ts`. Trading-phase cards (Smoke Bomb, Omen Stone, Grappling Hook, Shadow Purse, Sealed Treasure Chest) have no effect in a sale; their trading abilities come in milestone 6.

### Card status: automated, manual, outdated

Each card's English text and keyword are hashed. Each handler records the hash of the text it was written for, in `src/engine/written-for.ts`. If the card changes, the hashes differ and the card is reported as **outdated**. It stays playable: its effect is entered by hand in the calculator until the handler is updated. Cards with no handler are **manual**.

## Card art

The renders in `cards-wip` have the text baked in, so they'd go stale every time a card changes. The app draws each card from `cards.json` (name, base value, keywords, text) and uses the render's top band (Era name, Set pattern and icon) as the card header. A whole render is only used to zoom on a card whose text hash still matches the render.

## Tests

```
npm test
```

`tests/sell.test.ts` holds the 11 sample sales Joe checked, the rulebook examples and the rulings. It reads `data/cards.json`, so after a card edit, re-import first: a test that then fails points at a card whose handler needs updating. `tests/import.test.ts` uses small invented cards in `tests/fixtures`. When `config.json` (or the `VAULT_DIR` environment variable) points to the vault, one more test imports the real cards and checks there are no errors.

Joe's rulings for the calculator are in `docs/rulings.md`. Game records from before 0.1 are not used as test data.
