# Turnabout Auction Online

A browser table for Turnabout Auction: shared deck, hidden reserves, gold, phases, a sell calculator with readable breakdowns, and a record of every game. Built from the spec "Turnabout Auction Online: Build Spec".

**Joe's vault is only ever read.** The card notes, rulebook and changelog in the vault are the source of truth; this repository imports them.

## Status

| # | Milestone | State |
|---|---|---|
| 1 | Card import | Done |
| 2 | Sell calculator | Next |
| 3 | Online table | |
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

### Card status: automated, manual, outdated

Each card's English text and keyword are hashed. A card's effect in code (a *handler*, from milestone 2) records the hash it was written for in `src/cards/handlers/registry.ts`. If the card changes, the hashes differ and the card is reported as **outdated**. It stays playable: its effect is entered by hand in the calculator until the handler is updated. Cards with no handler are **manual**.

## Card art

The renders in `cards-wip` have the text baked in, so they'd go stale every time a card changes. The app draws each card from `cards.json` (name, base value, keywords, text) and uses the render's top band (Era name, Set pattern and icon) as the card header. A whole render is only used to zoom on a card whose text hash still matches the render.

## Tests

```
npm test
```

Unit tests use small invented cards in `tests/fixtures`. When `config.json` (or the `VAULT_DIR` environment variable) points to the vault, one more test imports the real cards and checks there are no errors.

Joe's rulings for the calculator are in `docs/rulings.md`. Game records from before 0.1 are not used as test data.
