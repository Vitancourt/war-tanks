# Phase 2 — Combat

> PRD milestone **M2** · Depends on: [Phase 1](phase1.md) · Next: [Phase 3](phase3.md)

## Goal
Make it a game: enemies that fight back, a bunker to defend, and a full win/lose loop for one level.

## Scope

### Damage model (PRD §9)
- [x] HP component for tanks and bunker
- [x] Armor facing multipliers: front ×0.75, side ×1.0, rear ×1.5
- [x] Splash damage with falloff; friendly-fire rules (enemies don't hurt each other with direct hits)
- [x] Tank destruction: explosion FX placeholder, wreck removal

### Command Bunker (PRD §4, §8.2)
- [x] Procedural bunker mesh at south edge, ringed by low walls
- [x] HP 200, visible damage stages, destroyed at 0 → loss

### Enemy tank — Brawler (PRD §6)
- [x] `EnemyTank` reusing the shared `Tank` base, enemy palette (desaturated red/charcoal)
- [x] Spawn gates at north edge; spawn scheduler (every 3–5 s, cap 4, quota per level, gate blocked if occupied)
- [x] Spawn effect

### AI (PRD §7)
- [x] Nav grid built from level obstacles (5 m tile resolution, see `docs/decisions.md`)
- [x] A* pathfinding + path following with steering
- [x] Line-of-sight raycasts for perception
- [x] State machine: Spawn → Advance → Engage (aim with lead + inaccuracy, fire)
- [x] Basic separation so enemies don't stack

### Game flow
- [x] Level state: quota counter, player lives (3), respawn at bunker after death
- [x] Win when quota destroyed; lose when bunker destroyed or lives exhausted
- [x] Simple overlay screens: Level Complete / Game Over / Restart

### HUD (minimal)
- [x] Player HP bar, lives, bunker HP bar, enemies remaining

## Out of scope
Destructible props, other enemy types, power-ups, scoring, menus beyond restart.

## Acceptance criteria
- Enemies path to the bunker around obstacles and shoot the player when in line of sight.
- Hits from the rear clearly do more damage than from the front.
- The level ends in a win when the quota is destroyed, and in a loss when the bunker or the player's lives are gone.
- Player respawns at the bunker with a life deducted.

## Tests (Vitest)
- Damage + armor-facing calculation
- Splash falloff
- Spawn scheduler (cap, interval, quota, blocked gate)
- A* on sample grids (path found, blocked, shortest)
- AI state transitions given perception inputs
