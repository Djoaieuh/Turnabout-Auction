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
4. **Sell, Step 1 (Choose):** click cards in your hand to put them up for sale in the middle. Click a card in your sale to store or attach cards, or take it back. Nobody sees your sale until everyone is ready.
5. **Sell, Step 2 (Actions):** every sale is flipped. The middle panel asks for your *Priority +X* actions, one priority at a time (+3, then +2, then +1): what each Eye of Ra destroys, what the Sacrificial Bowl, Torch of the Last Day or Prayer Beads take from your hand, the Yin-Yang swap, the Pearls' target. Do your own same-priority actions in the order you want. A priority with nothing to answer is skipped.
6. **Sell, Steps 3 and 4 (The sale, After the sale):** every sale is shown with a value on each card; hover a card for its breakdown. Open your sale for the last "of your choice" decisions (Victor's Crown, Spear of Mercy, a Lens of Ra tie), check the numbers, then Ready. When everyone is, gold is paid, *Priority −X* (after the sale) effects happen, sold cards go to the discard pile and the next turn starts.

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

## Simulation mode (balance testing)

`npm run simulate` plays games between bots on your PC, against the real rules and sale engine, and writes a balance report. The standard table is 4 players with all 5 Eras.

```
npm run simulate                          1000 games, 4 smart bots
npm run simulate -- --games 5000          more games (more certain numbers)
npm run simulate -- --seed 42             the same games again (every run prints its seed)
npm run simulate -- --bots mixed          2 smart + 2 random bots per table (to check the bots)
npm run simulate -- --bots versus         2 smart + 2 basic bots (to check the traders)
npm run simulate -- --bots smart,basic,basic,basic   any line-up; seats turn from game to game
npm run simulate -- --rounds 3            fewer rounds of negotiation per trading phase (default 6)
npm run tune                               tune the bots' habits by playing them against each other (see below)
npm run simulate -- --players 3           3 players
npm run simulate -- --workers 4           processor cores to use (default: all but one)
npm run simulate -- --cards other.json    another cards.json
npm run simulate -- --focus "Temple Bell"                      a focus page for one artefact (or several, with commas)
npm run simulate -- --from sim\hagglers --focus "Temple Bell"   the same from a finished run, in a second
```

Each run writes a folder in `sim/` (never on GitHub): **`report.html`** (open it in your browser: sortable tables of every artefact, Set, Era and pair, with the stand-out cards at the top), and `cards.csv`, `sets.csv`, `eras.csv`, `set_pairs.csv`, `card_pairs.csv`, `games.csv`, `summary.json` for your own spreadsheets. `npm run simulate -- --from sim/<folder>` rebuilds a report from a run's saved games without playing them again.

**Focus pages** (`focus-<card>.html` in the run's folder, linked from the report) show everything the simulation saw about one artefact: its 20 highest sales, 20 around the median and 20 lowest, each with the whole sale and how every value was worked out; its sales by turn; the cards it's most often sold with (and what that does to its value); every trade it was part of and every failed negotiation, step by step; and what happened to each copy in a few games. Every sale and negotiation is saved with the run, so you can make focus pages for any card later with `--from`, without simulating again. (Runs made before this was added need simulating again.)

**What it measures, per artefact:**
- **Sold boost**: how much more often players win in a game where they sold it (or used it: a trading-phase ability, a Heart of Obsidian destroyed during the sale, an Emperor's Sealed Urn that paid out) than players who didn't, in percentage points, with a 95% range.
- **Drawn boost**: the same for simply drawing it, whatever they did with it next. The fairest number for cards that aren't meant to be sold.
- Players who sell more cards win more, so almost every card has a positive sold boost; the report compares each card with the average card and marks the ones clearly above or below it.
- How often it's drawn, sold, used, kept until the end, traded and destroyed, and the median price bots paid for it when they bought it alone for gold; its final sell value (average, median, top 10%) and that value divided by its base value.
- **What it adds**: how much less its seller would have earned without it in the sale (it stays in their hand instead), and what it does to the other players' earnings.

**Per Set and per Era:** the same boosts, plus the win rate of players whose biggest earner was that Set.

**Synergies:**
- **Sets sold together**: every pair of Sets seen in one sale, how often, their sale total, and the win boost of players who made such a sale.
- **Artefacts sold together**: every pair of artefacts seen in one sale, with their **combo bonus**: the gold that needs both cards in the sale (what the seller loses without A, plus without B, minus without both). Above 0 they boost each other, and a big number is a combo worth a look; below 0 they overlap. Also what the two are worth together, and the win boost of players who sold both.

**The bots** (`src/sim/`) play like decent players, not perfect ones. They build their sale by trying many combinations with the real sale engine (storing, attaching, also to stored cards, moving cards in and out of containers, filling up to reach "7 or more" effects, what a Forgery copies, the Dagger, Torch and Yin-Yang choices), starting from each Set, each pair of Sets and each container filled with its most valuable cards, and shaking their best ideas to get out of dead ends, weigh keeping cards for later turns against drawing new ones, hide valuable cards in their reserve, use card abilities, and answer every "of your choice". Each bot has its own habits (how deep it thinks, how much it keeps, how greedy, stubborn and spiteful it is in trades) and sometimes picks a slightly worse sale, like a person. Bots only use what a player can see: never another player's reserve or the deck.

**How smart bots trade** (`src/sim/trader.ts`):
- They label the artefacts on their display, and the labels are public: **keep** (never for sale), **maybe**, or **sell** (it won't sell them, and it would rather draw a new card). Bots don't ask for what's marked keep.
- They look at every artefact on the other displays and work out, with the real sale engine, what each deal would do to their hand: buying a card, buying two from one player, swapping in a card they don't want, or selling one of theirs.
- They guess, from the other player's display only, how much the deal helps that player. Helping a rival costs them part of what the rival gains (a little more for a rival ahead of them, the leader, or on the last turn, but standings don't decide every trade). That sets their limit: the most they'll pay, or the least they'll take.
- Someone who asks for a card wants it: they charge at least half of what it's worth to the buyer (their guess, or the card's base value + 40 if that's more), First Trade Commission or not. A card they dump on their own, that's useless to them and helps the other player little, can go for free.
- They haggle: open well below their limit (if 100 is their most, they may open at 20), counter-offer when an offer isn't good enough, give up part of the gap each time, and accept when the other side meets them or patience runs out. Face-down cards can't be asked for back, so an offer with face-down cards is only accepted or refused.
- They keep a **shopping list**: they imagine their hand with the cards on the table that might be for sale (the 16 most promising), find the best sale they could make, and go after the pieces, most important first. They don't count on getting everything: a piece is worth what it adds on its own, plus half of what it would add to the whole plan. The list is redone whenever anything changes on the board, so pieces gain and lose value as trades happen, and a card its owner refused to sell drops out of the plan.
- They haggle with cards too: asked for a card they keep, they offer another one the buyer would want instead; buying, they may throw in a card they don't need rather than more gold. When a negotiation is stuck a few gold apart, they meet in the middle.
- They reveal face-down cards they don't need when another player clearly wants them, to sell them.
- They plan ahead for the last turn: a Calendar Stone, Torch of the Last Day, Prophetic Scroll or Emperor's Sealed Urn kept for later is worth what it will be worth then.
- They play for the places they can still reach: a rival they can no longer catch (or who can no longer catch them) matters much less. When first place is out of reach, the goal becomes the places around them, such as not being last.
- They judge every deal quickly first, then take a careful second look at the best few, and at any offer before they agree to it, so they don't miss (or sell off) a combo.
- They don't flip a card they bought this turn unless the profit is clear.
- Early in the trading they hold on to cards they might still need for a play they haven't found yet (more for flexible cards that store or attach, and for high base values). That fades as trades happen: after about three trades, a card that's useless to them and won't help the other player much can go for free. The First Trade Commission counts in full.
- Paying with a card they don't need beats paying with gold: every purchase they consider also comes in a version paid with their least useful card. A card their best imagined sale needs is never used as payment or sold off as spare.
- Big pieces first: they rank deals by expected profit plus half of what the card is worth to them, and their two biggest targets always get a careful look on their own (even after a bundle including them was refused).
- They price next turn's draws: every card drawn more or less next turn (Mummy's Sarcophagus, Dionysus's Wine Cup, Necklace of Quetzalcoatl) is worth a typical draw, when planning a sale and when choosing what the Eye of Ra destroys.
- They always think of storing and attaching when they weigh a trade and when they make their final sale (a card bought for a combo is never forgotten).
- They keep their word: an offer that meets their own last asking price is accepted. And every valuation in a turn uses the same dice, so comparing two hands measures the cards, not luck.
- They try to get rid of cards they won't sell (to someone who needs them, or face down with a little gold), since fewer cards in hand means more cards drawn.
- When a deal falls through they remember it, and look for the next best deal on the board as it now stands. After a refusal they wait a round before proposing to that player again (the 15-second wait in the online game).
- The **basic** bots sell the same way but make simple take-it-or-leave-it offers: the earlier bots, kept to check that the traders play better (`--bots versus`).

**Tuning the bots** (`npm run tune`): plays bots with slightly different habits (how much they keep, how greedy, eager, spiteful, how cheeky their first offer, how fast they give ground, how patient) against the current best, and keeps what wins. A challenger must win clearly more than its fair share, then do it again in fresh games. The winner is saved in `data/bot-personality.json`, and every simulation uses it from then on (delete the file to go back). The default run is about 3,000 games; `npm run tune -- --rounds 4 --challengers 4 --games 40` is shorter.

**Limits, for now:** bots don't bluff, don't lie about their labels, don't negotiate in chat, and don't reveal reserve cards to sell them, so cards that reward reading people (Company Ledger, Exotic Vase, Pot of Moderation, Torch of Olympia, Shadow Purse) are measured less reliably. A card whose text changed but whose code wasn't updated is played without its effect.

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

`tests/sell.test.ts` holds the sample sales Joe checked (some recomputed for 0.2 and 0.3, noted in the file; the Forgery one was dropped in 0.3), the rulebook examples, the rulings and the 0.2, 0.3 and 0.4 changes. It reads `data/cards.json`, so after a card edit, re-import first: a test that then fails points at a card whose handler needs updating. `tests/import.test.ts` uses small invented cards in `tests/fixtures`. When `config.json` (or the `VAULT_DIR` environment variable) points to the vault, one more test imports the real cards and checks there are no errors.

Joe's rulings for the calculator are in `docs/rulings.md`. Game records from before 0.1 are not used as test data.
