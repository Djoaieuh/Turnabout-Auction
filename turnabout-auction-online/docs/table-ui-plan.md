# Table UI and in-game trading: what gets built

The chosen look is **AK · Velvet Night** (design canvas, Round 7). The layout comes from AE: the others' displays are glass cabinets on the wall, you sit at a black marble table with your display in a vitrine, your reserve as a hand at the bottom, Ready bottom right.

Rules are from the 0.1 rulebook. Where the rulebook leaves something open, the choice made here is marked **(default)** so it can be changed.

## 1. The table

- Wall of cabinets, one per other player, sized from the number of players (3 to 6, more if Eras allow). Each cabinet has a header (portrait initial, name, gold, status, reserve shown as a fan of backs) and three shelves.
- A cabinet holds up to 15 cards on its shelves at full size; past 15 the cards overlap so any number fits. Card count shown ("12 cards").
- Your vitrine: your display in one row, cards overlap when there are many. Your reserve: a fanned hand at the bottom of the screen, only you see the faces.
- Middle of the table: what the current phase asks of you.
- Deck (with count) and discard pile (top card, click to browse) on the left; turn and phase plaque on the right.
- Your portrait, gold and reserve count bottom left, with Log and chat, Invite, Tools.
- Ready button bottom right; its label and meaning change with the phase.
- Status on every seat: placing, trading, done, choosing a sale, sale confirmed, connected or not.

## 2. Looking at cards

- Hover any face-up card anywhere: big readable zoom next to it.
- Click a cabinet: opens that player's whole display full size, with Propose a trade.
- Discard pile: click to see every discarded card.
- Card text fallback when there's no render (drawn card face).
- French / English switch kept.

## 3. Draw phase

- Drawn cards appear in the middle with a Hand / Display toggle each; reserve limit enforced (4 total).
- Ready places them; Unready to change your mind. Everyone's new cards appear at the same moment.
- The others show "Placing N new cards" until they're ready.
- Next-turn effects applied automatically when the draw happens: extra draws (Cursed Scepter, Dionysus's Wine Cup, Necklace of Quetzalcoatl's 4+ Serpent reward), no draw (Mummy's Sarcophagus).
- Necklace of Quetzalcoatl's drawback (0.2): once everyone has placed their cards, at the end of the draw phase, you pick 2 artefacts of your hand to destroy; trading starts after that.

## 4. Trading

- Propose a trade to any player: pick cards from your display (given face up), cards from your reserve (given face down), and gold; ask for cards from their display and gold. You can't ask for reserve cards: those can only be offered, face down, by their owner. Optional message (bluffing allowed).
- Checks: you own it all, enough gold, and the receiver's reserve has room for the face-down cards.
- The other player sees the offer arrive and can Accept, Decline or Counter (a counter is a new offer the other way, pre-filled). After a decline, the proposer waits 15 seconds before proposing to that player again (countering or withdrawing doesn't start the wait).
- You can cancel your offer until it's answered. Several offers can be open at once.
- Offers that can no longer happen (a card moved, gold spent) are cancelled automatically with a reason.
- On accept: everything changes hands at once. Face-up cards go to the receiver's display, face-down ones to their reserve. Cards are marked as obtained by trade.
- First Trade Commission paid automatically (50 × turn to both players); the plaque shows who got it.
- The server keeps track of trades for card effects: first trade, who you traded with, number of trades (no more ticking boxes at the sale).
- Everyone sees every completed trade: who, the face-up cards, gold, and face-down cards as backs **(default)**. A line is drawn between the two cabinets for a moment, and it goes in the log.
- Offers to a player who already clicked Done still arrive **(default)**. When the phase ends, open offers are cancelled.
- Reveal a card from your reserve to your display at any time (click it in your hand).
- Trading-phase card abilities as buttons on the card: Sealed Treasure Chest, Omen Stone, Smoke Bomb, Grappling Hook (every other player picks one of theirs to reveal), Shadow Purse (steal the commission). Mummy's Mask is destroyed automatically whenever it's put on display.
- Done trading (Ready) and Not done.

## 5. Selling

- Click cards in your hand or display to add them to your sale; selected cards are ticked.
- The middle shows your sale as it will be sold, in its two groups.
- Store and attach: on a Container or Attachment card, "Store a card" / "Attach to…" lets you place cards; Convincing Forgery picks what it copies. Invalid combinations are refused with the reason.
- Two-Set Rule checked live, with the problem shown in plain words.
- Confirm sale (Ready). Unconfirm to change it until everyone has confirmed.
- Shows who has confirmed and who you're waiting for. Nobody sees anyone's sale before the reveal.

## 6. Reveal and results

- When everyone has confirmed, every sale turns face up at once in the sellers' cabinets and your vitrine, each card with its sell value.
- The middle becomes the leaderboard: rank, gold gained this turn, total.
- Click a player (or a card) for the sale details: per card, base value, every bonus and penalty with where it came from, multipliers, final value; gold gained or lost from other effects; destroyed cards; next-turn effects.
- Choices that happen while calculating ("of your choice") and cards that still need a manual answer are asked here, before confirming.
- Ready = Next turn.

## 7. End of the game

- After turn 5: winner screen with podium, every player's final gold, shared win on a tie.
- A few stats from the game: best single sale, most trades, biggest display.
- Game record (every turn's sales and gold), Play again with the same players, Back to the lobby.

## 8. Lobby and the rest

- Create a game, share the link or code, join, pick the Eras (players + 1), start.
- Log and chat drawer, kept from now.
- Tools menu (manual fixes) kept for anything a card does that isn't automated, every use logged.
- Reconnecting keeps your seat (already works).

## Not in this milestone

- Sounds and longer animations.
- Hosting online (next step after this).
