# Phase 4 — Content

> PRD milestone **M4** · Depends on: [Phase 3](phase3.md) · Next: [Phase 5](phase5.md)

## Goal
Fill out the game: the full enemy roster, power-ups, 10 levels, and scoring.

## Scope

### Enemy roster (PRD §6)
- [x] **Scout** — fast, 1 hit, rushes the bunker, avoids fights
- [x] **Brawler** — tune existing behaviour
- [x] **Heavy** — slow, 4 hits, thick front armor, shoots through buildings to shorten its path
- [x] **Hunter** — long range, targets the player, keeps distance
- [x] Distinct silhouettes per type
- [x] AI additions: Flank and Retreat states (PRD §7.1), per-type targeting preference
- [x] Difficulty scaling per level: reaction time, aim error, concurrency cap (4 → 6), type mix

### Bonus carriers & power-ups (PRD §10)
- [x] ~1 in 5 enemies flagged as bonus carrier (glowing marker)
- [x] Drop on death; pickup despawns after 15 s
- [x] Repair Kit, Shield, Rapid Fire, AP Shells (pierce steel, +50% dmg), Airstrike, Fortify, Extra Life
- [x] Power-up timers in HUD

### Levels (PRD §8.3)
- [x] Level data format (TS/JSON grid + metadata: quota, enemy mix, spawn rhythm, time of day, district theme)
- [x] Level loader + city builder from data
- [x] 10 handcrafted levels following the difficulty curve (L1 open grid → L3 Heavies → L5 Hunters + canals → L7 dense downtown → L10 finale)
- [x] Time-of-day lighting presets (dawn, noon, dusk, night with headlights/emissive windows)
- [x] District themes: suburb, downtown, industrial docks

### Scoring & progression (PRD §11)
- [x] Points per kill, ×1.5 rear-armor kills, prop bonus, bunker self-damage penalty
- [x] Level-clear bonuses (bunker HP, no-damage, time)
- [x] Lives carry between levels; bunker resets each level
- [x] Local high scores (top 10 + initials, `localStorage`); sequential level unlock

## Out of scope
Final menus, audio, settings, performance tuning (Phase 5).

## Acceptance criteria
- Each enemy type is visually distinct and behaves according to its role.
- All 7 power-ups work and show timers in the HUD.
- All 10 levels load from data and can be completed.
- Score breakdown is correct; high scores and unlocked levels persist across reloads.

## Tests (Vitest)
- Level data parsing/validation
- Scoring rules and bonuses
- Power-up effects and expiry
- Bonus-carrier selection with seeded RNG
- Per-type AI target selection
