# Rulings from Joe (2026-11-28, updated for 0.2 on 2026-12-03)

Answers to the pre-build questions, for game version 0.1. Each line that affects a calculation becomes a test in milestone 2. Joe's vault stays the source of truth: copy anything here that belongs in `Rules Audit.md`, and the vault wins if they ever disagree.

Where Joe didn't comment, he accepted the suggested reading.

## Sell phase order

- **All sales are simultaneous.** Every player's sale resolves at the same time, so cards that affect other players' sales (Sun Disk, Lens of Ra, Crown of Ra, Altar of Ra) need no player order. The rulebook's "go around the table" is wrong.
- **Order of resolution, for all players at once:**
  1. "When you sell" effects that destroy artefacts (so Hungry Idol and Altar of Ra see them). This follows the earlier Rules Audit ruling; Joe's own list starts at step 2.
  2. Base value changes.
  3. Sell value changes (flat bonuses and penalties).
  4. Final sell value changes (multipliers).
- Balancing Stones' swap happens before Serpent Locket's base value change.
- Destroy effects in the same sale: Obsidian Dagger first, then Ceremonial Torch, then Obsidian Skull, then Altar of Ra.

## Cards

| Card | Ruling |
|---|---|
| Serpent Locket | Attached to A, B stored inside; all three join A's group. A loses up to 30 base value (never below 0); B gains what A lost. With 4+ Serpent, A becomes A+B and B becomes B+A, both from the values before the swap. |
| Convincing Forgery | Must copy another artefact in the same sale, chosen in Step 1. Becomes it entirely, keyword included, and counts as the copied card's Set for the Two-Set Rule. Can't copy another Forgery. |
| Golden Contract | Each "If" on your sold artefacts that is true gives that artefact +30. Penalty "If"s count. "Repeat for each…" cards count once per repetition that's true. |
| Daruma Doll | Each "If" on your sold artefacts that is false gives all your artefacts +20 (the Doll too). Cards that lost their effects don't count. Several Dolls stack. |
| Pile of Doubloons | 4 units, base value 10 each, bonuses applied per unit. Counts as 4 artefacts everywhere (7 or more, Temple Statue, War Fan, Racing Chariot), and as **4 destroyed artefacts** for Hungry Idol. Reads as 10 for Victor's Crown and Mummy's Collar. |
| Smuggling Crate | Up to 2 stored. They lose all effects, penalties and "when you sell" effects included, but still earn base value plus bonuses from other cards and still count for their own Set. |
| Blessing Charm | Attached artefact gains the highest base value among the artefacts you kept (at the reveal); +0 if you kept nothing. |
| Grappling Hook | Reveal it; each other player who has a reserve picks one of their own reserve cards to reveal. Counts as revealing (Secret Scroll, Shinobi Mask, Mummy's Mask). |
| Jade Necklace | Next turn, right after your draw, destroy 2 cards of your choice from your hand (all of them if you have fewer). With 4+ Serpent, draw 2 extra after your normal draw instead. Nothing on turn 5. Rising Sun Amulet overrides the extra draws. |
| Eclipse Stone | Only your own "last turn" conditions are met on that turn, including Sealed Urn's 300 gold. The game doesn't end; "next turn" effects still happen. |
| Prophetic Scroll | Doubles the attached card on the last turn (or an Eclipse turn). Several on one card stack, ×2 each. Otherwise sells for its own value. |
| Hungry Idol | +50 per artefact of yours destroyed this turn, whatever destroyed it (Obsidian Skull, Dagger, Torch, Altar of Ra, Jade Necklace, Mummy's Mask, or Smoke Bomb, Omen Stone or Sealed Treasure Chest destroying itself). Pile of Doubloons counts as 4. Cards shuffled away by Smoke Bomb don't count. |
| Victor's Crown | Compares base values across all players' sales, after base value changes; ties go your way. Doubles one of your artefacts with that value (your choice) and the Crown. **If the Crown itself is the highest, it is doubled twice (×4).** |
| Treasure Map Part | **The count updates as each Map Part is sold.** Three Map Parts sold together with none sold before: the 1st is worth 40, the 2nd 80, the 3rd 120 (total 240). Map Parts from earlier turns raise the starting count. A Forgery copying a Map Part counts. |
| Mummy's Collar | +60 per other artefact in your sale (stored and attached included) with base value 80 or more, after base value changes. |
| Spear of Mercy | **Base value is 100** (the card is right; the 0.1 Changelog says 60). "Least gold" is read from gold at the reveal, before anyone is paid. If two players tie for least, the Spear's owner chooses. |
| Crown of Ra | However many are sold, every artefact sold that turn is doubled exactly once. |
| Altar of Ra | Each player picks which of their own sold artefacts to destroy (the Altar itself is allowed). Everyone gains the gold, the Altar's owner included. |
| Lens of Ra | Your own other sold artefacts lose 10 too; the attached card gains your total loss. Other players gain 10 gold per artefact they sold (Pile of Doubloons = 4). |
| Serpent's Eye | The 500 cap is on your own sale's total; gold from other players' cards (Lens, Altar, Spear) doesn't count toward it. |
| Katana Stand | Gives nothing if empty. |
| Ankh | Its base value can't be changed either: Serpent Locket and Balancing Stones leave it at 80 (and the Locket's other artefact gets nothing). |
| Commander's War Fan | "7 or more" includes the Fan itself. |

## Confirmed 2026-11-28 (after the calculator was built)

- **Your hand is checked after it's destroyed.** Offering Bowl, Blessing Charm and Temple Bell look at your hand after the sale's destroy effects (Dagger, Torch, Skull). An Obsidian Skull emptying your hand makes an Offering Bowl triple. *(The rulebook still says holdings are checked at the reveal; see the suggested wording below.)*
- **"If not" is a condition.** Midas's Coin has two per other player, "If you have less gold" and "If not": one is always met and one isn't, for Golden Contract and Daruma Doll.
- "If"s that can never be met on a sold card (Mummy's Mask, Grappling Hook, Shadow Purse, Sealed Urn, an undestroyed Heart of Obsidian) still count as unmet for the Daruma Doll.
- A Pile of Doubloons given a bonus gets it on each of its 4 units (Cleopatra's Pearls on the Pile is +10 × 4).

## Suggested wording for Joe's files

Not applied: the vault is Joe's. When a card's text changes, the app shows it as outdated until its handler is checked against the new text.

**Obsidian Skull** (so it's clear it destroys last)
- EN: "When you sell this artefact, after every other effect that destroys artefacts from your hand, destroy your entire hand. If you are selling 4 or more artefacts from the Curse of the Serpent Set, give all your other artefacts 30 sell value instead."
- FR: "Quand vous vendez cet artéfact, après tous les autres effets qui détruisent des artéfacts de votre main, détruisez toute votre main. Si vous vendez 4 artéfacts ou plus de la collection Malédiction du Serpent, donnez plutôt 30 de valeur de vente à tous vos autres artéfacts."

**Obsidian Dagger** (optional once the Skull says it; also "When selling" → "When you sell", like the other cards)
- EN: "When you sell this artefact, choose an artefact from your hand and destroy it to give all your artefacts 20 sell value. This happens before the Obsidian Skull destroys your hand."
- FR: "Quand vous vendez cet artéfact, choisissez un artéfact de votre main et détruisez-le pour donner 20 de valeur de vente à tous vos artéfacts. Cela se produit avant que le Crâne d'Obsidienne ne détruise votre main."

**Rulebook, "When conditions are checked"** (the first sentence of the second paragraph)
- Now: "All of these are checked **when the sales are revealed** (Step 2), together with conditions about *what you're selling*."
- Suggested: "All of these are checked **after the sales are revealed and every 'When you sell' effect has destroyed what it destroys** (Step 3), together with conditions about *what you're selling*. An artefact destroyed from your hand no longer counts as held."

## Sample sales

All 11 sample sales in `docs/sample-sales.md` were checked and confirmed by Joe on 2026-11-28. They are tests in `tests/sell.test.ts`.

## Table and app

- **Players:** build for 3 and up (Eras = players + 1), test with 3 and 4.
- **First trade:** the first trade accepted in the app is the first trade.
- **Undo:** placement until confirmed; trade offers until accepted; a locked sale until everyone has locked in. Reveals and accepted trades are final.
- **Talking:** Discord alongside; the app has a simple text chat.
- **Test data:** don't use the game records (they're pre-0.1). Ask Joe for agreed sales instead.
- **Card art:** the app uses the finished renders in `cards` (`cards/en`, `cards/fr`). `cards-wip` is for testing and sandbox only; never use it.
- **Hosting:** $0 a month, client on GitHub Pages under Joe's account. Repository name: `turnabout-auction-online` (suggested, not yet confirmed).
- **Card source:** the live vault, `Documents\Turnabout Auction` (the confirmed game), with its renders in `cards`. `Documents\Turnabout Auction - SANDBOX` is Joe's drafts (renders in `cards-wip`); the game never reads it. (Until 1 Dec 2026 the game read the sandbox, back when the live vault was older than 0.1.)

## Version 0.2 (from Changelog.md and the 0.2 rulebook, 2026-12-03)

0.2 replaces the 0.1 order of resolution above. Card names in the sections above are the 0.1 names (Altar of Ra is now Eye of Ra, Treasure Map Part is Captain Kidd's Map Piece, and so on; see the Changelog's *Renamed* list).

- **Order of resolution:** Step 1, before unveiling: the sale, what's stored and attached, what a Forgery copies, and the *Before unveiling* choices, made in secret. Artefacts set aside from the hand (Obsidian Dagger, Torch of the Last Day) leave it there; the Yin-Yang Medallion's swap happens now. Step 2, on unveiling: Eye of Ra first, for every player; then each player's own *On unveiling* effects in the order they choose; then the set-aside artefacts are destroyed. Step 3: base value changes (Serpent Locket), then conditions, then sell values. After the sale: Spear of Mercy, Emperor's Sealed Urn.
- **Conditions are checked once the unveiling is over**, after everything destroyed before or during it. Those destroyed artefacts count as destroyed this turn (Devouring Idol, Heart of Obsidian).
- **Every gain is separate.** "Again" and "another" are a second gain (Cleopatra's Crown, Pearls and Mirror, Sun Disk). Cleopatra's Jewelry Box gives a stored artefact +20 per gain from another artefact. **"X more" is a second gain too** (Smuggler's Secret Map, Secret Scroll, Scales of Themis; Joe, 3 Dec). Losses aren't gains; Royal Doubloons' 4 units each react.
- **Eye of Ra:** each player picks the sold artefact they destroy (the lowest base value if they don't). It no longer counts as sold (Map Pieces sold, counts, conditions). Gold is 2× its base value after the Yin-Yang Medallion's swap, which is chosen and done before unveiling for that reason (Joe, 3 Dec). Every Eye of Ra on the table triggers, even one another Eye destroyed (Joe, 3 Dec).
- **Lens of Ra:** highest base value in each sale after base value changes; Royal Doubloons are 4 artefacts of 10. Two Lenses each multiply. Its "If" (Egyptian) counts once per sale it looks at, like Midas's Coin.
- **Obsidian Dagger / Torch of the Last Day:** optional. If the Dagger (or Torch) is destroyed at the unveiling (Eye of Ra), its set-aside artefacts are not destroyed (Joe, 3 Dec): they go back to the hand, where an Obsidian Skull can still destroy them, and there's no bonus. The Torch needs the last turn (or your own Eclipse Stone).
- **Yin-Yang Medallion:** the pair is chosen and swapped before unveiling, so the Eye of Ra and everything after it see the swapped values.
- **Spear of Mercy:** least gold once every player has been paid (sale and other gold), before any *After the sale* effect: several Spears and the Sealed Urn don't change who has the least (Joe, 3 Dec). A tie including the Spear's owner goes to the owner; otherwise the owner chooses.
- **Serpent's Eye:** caps only the gold from your sale; Eye of Ra and Spear of Mercy gold isn't capped.
- **Captain Kidd's Map Piece:** every other Map Piece sold this game, the ones in the same sale included (3 together, none before: 120 each).
- **Necklace of Quetzalcoatl:** at the end of next turn's draw phase, after everyone has placed their cards, even if you couldn't draw. It counts for the Devouring Idol.
- **Emperor's Sealed Urn:** two conditions ("last turn", "still in your hand"); a sold Urn meets at most the first.
- **Containers and attachments:** a container can't be stored inside another; an artefact has at most 1 attachment. Checked when you confirm your sale.

## Version 0.3 (from Changelog.md, 2026-12-06)

0.3 changes cards only; the rules above still apply. Convincing Forgery is gone, so ignore what's said about it above (the code still understands it, for old games).

- **Lens of Ra:** now the **lowest** base value in each sale (after base value changes), doubled, tripled if Egyptian. Royal Doubloons are still 4 artefacts of a quarter of its base value, so a Doubloon unit is often the target. On a tie, that sale's owner chooses.
- **Golden Daruma:** +20 to all your artefacts **for each artefact with an unmet condition**. An artefact counts once however many of its conditions are unmet (Royal Seal, Midas's Coin, the Arts cards, Sealed Urn count 1 each). Cards that lost their effects still don't count.
- **Commander's War Fan:** with 7 or more artefacts sold (the Fan included), the Fan gains nothing for itself and your other artefacts gain 10 each instead.
- **Temple Bell:** half the highest base value in your hand, rounded down.
- **Golden Scarab** ×2, **Rearguard Banner** +20, **Scales of Themis** +30 and +30 more.
