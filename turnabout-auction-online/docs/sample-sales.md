# Sample sales to check (version 0.1)

Worked out by hand from the 0.1 cards and `docs/rulings.md`. Joe: tick each one that's right, or write the correct number next to it. Once checked, every sale here becomes a test the sell calculator must pass.

Order used everywhere: destroy effects → base value changes → flat bonuses and penalties → multipliers. All players' sales resolve at the same time.

---

## 1. Treasure Maps counting up, with Pile of Doubloons and Loot Sack

Turn 3. You sold 1 Treasure Map Part on turn 2.
**Sale:** 3 × Treasure Map Part, Pile of Doubloons, Smuggler's Account, Loot Sack. That's 9 artefacts (the Pile counts as 4), so Loot Sack is on.

| Artefact | Working | Value |
|---|---|---|
| Map Part (1st) | 40 + 40 (1 sold before) + 20 Sack | 100 |
| Map Part (2nd) | 40 + 80 + 20 | 140 |
| Map Part (3rd) | 40 + 120 + 20 | 180 |
| Pile of Doubloons | 4 units × (10 + 20 Account + 20 Sack) | 200 |
| Smuggler's Account | 30 + 20 Sack | 50 |
| Loot Sack | 30 + 20 Account + 20 own | 70 |
| **Total** | | **740** |

- [✅] Correct

## 2. Victor's Crown

Other sales this turn: Smuggler's Account (30) and Pile of Doubloons (units of 10).

**2a.** Sale: Victor's Crown, Wine Jug. The Crown (50) is the highest base value of all sales, so it's doubled twice.
Victor's Crown 50 × 4 = 200; Wine Jug 30. **Total 230.**
- [✅] Correct

**2b.** Sale: Victor's Crown, Hermes's Sandals (obtained this turn). The Sandals (120) are the highest.
Sandals 120 × 2 = 240; Crown 50 × 2 = 100. **Total 340.**
- [✅] Correct

## 3. The Arts: "exactly 3"

**3a.** Marble Bust, Marble Head, Marble Legs: each 50 × 2 × 3 = 300. **Total 900.**
- [✅] Correct

**3b.** The same three plus a Lyre: 4 Arts, not exactly 3, so nothing doubles. 4 × 50. **Total 200.**
- [✅] Correct

**3c.** Marble Bust, Marble Head, Convincing Forgery copying the Marble Head. That's exactly 3 Arts, but there are no Legs, so no ×3. Each 50 × 2. **Total 300.**
- [✅] Correct

## 4. Temple Statue, Pile of Doubloons and Smuggling Crate

**4a.** Sale: Temple Statue, Pile of Doubloons. The Pile counts as 4 other artefacts.
Statue 300 − 4 × 50 = 100; Pile 4 × 10 = 40. **Total 140.**
- [✅] Correct

**4b.** Sale: Smuggling Crate (storing Temple Statue and Mummy's Sarcophagus), Pile of Doubloons. The stored cards lose their effects, so the Statue has no penalty and the Sarcophagus doesn't stop your next draw.
Statue 300; Sarcophagus 300; Crate 30; Pile 40. **Total 670.**
- [✅] Correct

## 5. Mummy's Collar after a base value change

Sale: Mummy's Collar, Ankh, Serpent Locket (attached to the Cursed Scepter, with the Mummy's Mask stored inside). Fewer than 4 Serpent cards, so the Locket steals.
Base values after the steal: Scepter 120 − 30 = 90, Mask 120 + 30 = 150.
The Collar counts Ankh 80, Scepter 90 and Mask 150, which is 3 × 60.

| Artefact | Value |
|---|---|
| Mummy's Collar | 60 + 180 = 240 |
| Ankh | 80 |
| Cursed Scepter | 90 |
| Mummy's Mask | 150 |
| Serpent Locket | 40 |
| **Total** | **600** |

- [✅] Correct

## 6. Sun Disk, Lens of Ra and Crown of Ra across three players

Turn 2, nobody has sold a Map Part before.
- **A:** Sun Disk with Lens of Ra attached, Cleopatra's Jewelry Box
- **B:** Crown of Ra, Treasure Map Part
- **C:** Wine Jug

The Sun Disk gives every sold artefact +20, and Egyptian ones +40 in total. The Lens makes every other sold artefact lose 10. A's losses go to the Sun Disk, and B and C get theirs as gold. The Crown of Ra doubles everything.

| Player | Artefact | Working | Value |
|---|---|---|---|
| A | Sun Disk | (50 + 40 − 10 + 20 from A's losses) × 2 | 200 |
| A | Lens of Ra | (20 + 40) × 2 | 120 |
| A | Jewelry Box | (20 + 40 − 10) × 2 own × 2 Crown | 200 |
| | **A total** | | **520** |
| B | Crown of Ra | (50 + 40 − 10) × 2 | 160 |
| B | Treasure Map Part | (40 + 20 − 10) × 2 | 100 |
| | **B total** | 260 sale + 20 gold from the Lens | **280** |
| C | Wine Jug | (30 + 20 − 10) × 2 | 80 |
| | **C total** | 80 sale + 10 gold from the Lens | **90** |

Assumption to check: the card the Lens is attached to (the Sun Disk) also loses its 10, then gets A's total loss of 20.
- [✅] Correct

## 7. Spear of Mercy

Turn 4, gold at the reveal: A 900, B 1200, C 700.
A sells Spear of Mercy and Daruma Doll. Spear 100 × 3 = 300. Daruma Doll 20, since no "If" on A's artefacts goes unmet. **A gets 320, and C (least gold) gets 300.**
- [✅] Correct

## 8. Golden Contract and Daruma Doll

Turn 3. You took part in the first trade. Your Hermes's Sandals were obtained last turn. Another player is selling 6 artefacts.

**8a.** Sale: Golden Contract, Racing Chariot, Olympic Flame, Hermes's Sandals.
"If"s met: the Chariot's (another player sells more) and the Sandals' (not obtained this turn). The Flame's isn't met.

| Artefact | Working | Value |
|---|---|---|
| Golden Contract | 40 | 40 |
| Racing Chariot | 150 − 80 + 30 | 100 |
| Olympic Flame | 100 | 100 |
| Hermes's Sandals | 120 − 80 + 30 | 70 |
| **Total** | | **310** |

- [✅] Correct

**8b.** Same, with a Daruma Doll instead of the Contract. 1 "If" isn't met (the Flame's), so all your artefacts get +20.
Daruma 40; Chariot 150 − 80 + 20 = 90; Flame 120; Sandals 120 − 80 + 20 = 60. **Total 310.**
- [✅] Correct

## 9. Obsidian Skull, Hungry Idol, Heart of Obsidian

You keep Pile of Doubloons, Ankh and Heart of Obsidian in hand, and sell Obsidian Skull and Hungry Idol.
The Skull destroys your whole hand: the Pile (counts as 4), the Ankh and the Heart, so 6 destroyed. The destroyed Heart gives your sold artefacts +40.
Obsidian Skull 100 + 40 = 140; Hungry Idol 50 + 6 × 50 + 40 = 390. **Total 530.**
- [✅] Correct

## 10. Commander's War Fan at 6 and 7 artefacts

**10a.** Sale: War Fan, Pile of Doubloons, Smuggler's Commission. That's 6 artefacts.
The Fan gets +30 per other artefact (5) and +30 from the Commission (not Pirate) = 210. The Pile is 4 × (10 + 10 Commission) = 80. The Commission is 30. **Total 320.**
- [✅] Correct

**10b.** Add a Loot Sack. Now there are 7 artefacts, so the Fan gets +10 per other artefact instead, all your other artefacts get +10 from it, and the Sack gives everything +20.

| Artefact | Working | Value |
|---|---|---|
| War Fan | 30 + 60 + 30 Commission + 20 Sack | 140 |
| Pile of Doubloons | 4 × (10 + 10 Fan + 10 Commission + 20 Sack) | 200 |
| Smuggler's Commission | 30 + 10 Fan + 20 Sack | 60 |
| Loot Sack | 30 + 10 Fan + 10 Commission + 20 | 70 |
| **Total** | | **470** |

- [✅] Correct

## 11. Eclipse Stone on turn 2

Sale: Eclipse Stone, Calendar Stone, Prophetic Scroll (attached to the Calendar Stone).
Calendar Stone: 50 + 2 turns × 20 = 90, × 2 last turn, × 2 Scroll = 360. Eclipse Stone 40. Prophetic Scroll 30. **Total 430.**
- [✅] Correct

---

## New questions found while writing these

1. **Ankh and base value changes.** If a Serpent Locket steals from an Ankh, or Balancing Stones swap its base value, does the Ankh sell for its new base value? Or does "cannot be modified" protect the base value too?
2. **Obsidian Skull with Obsidian Dagger in the same sale.** Both destroy from your hand "when you sell". Which goes first? Can the Dagger still destroy a card if the Skull has already destroyed your whole hand?
