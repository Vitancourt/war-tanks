# Phase 6 — Behind Enemy Lines

> Redesign after Phase 5 · Depends on: [Phase 5](phase5.md)

## Goal
Make the game strategic. Remove base defense, and make the player a lone tank behind enemy lines that must destroy targets and reach extraction alive.

## Scope

### Mission structure
- [x] Remove the Command Bunker, its ring walls, the Fortify power-up and lives (one life per mission)
- [x] New tiles: targets `F` depot / `A` artillery / `R` command post, garrison `G`, supply `S`, extraction `Z`
- [x] Mission state: targets → extraction; briefing screen before deploying
- [x] Regenerate the 10 maps with targets on city blocks, garrisons ≥ 40 m from insertion, supplies and extraction

### Stealth & spotting
- [x] Visibility model (distance, speed, foliage, night, muzzle flash), per-tank detection meter, view cones
- [x] Hearing: engine noise, torpedo/MG fire, ramming props
- [x] HUD stealth indicator (Hidden / Suspected / Spotted)

### Enemy squads & tactics
- [x] Squads with shared alert, last known position, patrol waypoints, formation slots, regroup after losses
- [x] Per-tank states: patrol / search / engage / flank / retreat
- [x] Contact relay: shouted nearby, radioed map-wide while a command post stands
- [x] Reinforcement squads from the north while in contact (command post required)
- [x] Artillery batteries: ranging delay, barrages with warning rings

### Logistics & damage
- [x] Limited torpedoes / MG rounds, supply crates, Ammo Cache power-up
- [x] Module damage (tracks, turret, engine) by armor face; hold-R field repair
- [x] Sustained MG fire wears down targets (no soft-lock when out of torpedoes)

### Balance (from autopilot playthroughs)
- [x] Hull 160, stronger front armor; enemy reloads 2–3 s; torpedo 50 damage
- [x] Ranging shots and moving-target penalty for enemy gunners
- [x] Slower, distance-weighted detection; detection bleeds off so concealment works

## Acceptance criteria
- All 10 missions parse and are completable (tests).
- Stealth: hidden in foliage when still; detected when driving or firing in view (live browser check).
- Autopilot completes missions 1–2; later missions require stealth play.
- 94 unit tests pass; lint and build clean; no console errors.
