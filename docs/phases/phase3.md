# Phase 3 — Destruction

> PRD milestone **M3** · Depends on: [Phase 2](phase2.md) · Next: [Phase 4](phase4.md)

## Goal
Make the city react: buildings, trees and cars break, and the battlefield (collision + AI routes) changes with them.

## Scope

### Prop framework
- [x] `Prop` entity with HP, damage stages, collision shape, nav-grid footprint
- [x] `propDestroyed` / `propDamaged` events
- [x] InstancedMesh for repeated props; merged static geometry per city block

### Prop types (PRD §8.2)
- [x] **Buildings** (small / medium / tall): Intact → Damaged (cracks, smoke, partial collapse) → Rubble; rubble is drivable low cover
- [x] **Trees**: fall on 1 hit or ram → passable log/stump; standing foliage blocks AI vision (not shells)
- [x] **Cars**: crushed (flattened) when driven over; shot → short fuse → explosion, 25 splash in 4 m, can chain
- [x] **Concrete barriers**: 2 hits
- [x] **Steel walls**: indestructible (AP shells come in Phase 4)
- [x] **Water/canals**: impassable for tanks, shells pass over

### World updates
- [x] Collision shapes swap per damage stage
- [x] Local nav-grid invalidation on `propDestroyed`; affected enemies replan within 1 s
- [x] Heavy-style "shoot through building" hook in AI (used by Heavy in Phase 4)

### FX
- [x] Pooled particles: dust burst, debris chunks (cosmetic), smoke from damaged buildings/tanks
- [x] Explosions, camera shake, tread-mark decals (capped)

### Decision point
- [x] Evaluate whether custom collision is enough for destruction; adopt Rapier only if needed (decided: custom, see `docs/decisions.md`)

## Out of scope
New enemy types, power-ups, scoring, final levels.

## Acceptance criteria
- A building collapses to rubble after enough hits, and tanks can drive through it.
- AI routes through newly opened paths within 1 s.
- Driving over a car flattens it; shooting a car makes it explode and damages nearby tanks (including chain reactions).
- Standing trees hide the player from enemy vision; felled trees don't.
- Test city stays at 60 FPS during heavy destruction.

## Tests (Vitest)
- Prop damage stage transitions
- Nav-grid local invalidation + replan
- Car fuse/chain explosion logic
- LOS with foliage occlusion
