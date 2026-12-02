# Phase 1 — Prototype

> PRD milestone **M1** · Depends on: nothing · Next: [Phase 2](phase2.md)

## Goal
Prove the core feel: a tank you can drive and aim, both camera views, and visible shells hitting things in a simple test city.

## Scope

### Project setup
- [x] Scaffold Vite + TypeScript (strict) project with three.js (pinned version)
- [x] ESLint + Prettier, Vitest configured, `npm run dev | build | test | lint` scripts
- [x] Folder structure per PRD §15 (`src/core`, `entities`, `systems`, `world`, `ui`, …)

### Core engine
- [x] Renderer, scene, resize handling, hemisphere + directional light, fog
- [x] Fixed-timestep loop (60 Hz) with render interpolation (`src/core/loop.ts`)
- [x] Input manager: keyboard state, mouse delta, pointer lock, `Esc` releases
- [x] Simple event bus

### Player tank (PRD §5)
- [x] Procedural low-poly tank mesh: hull, tracks, turret, barrel (separate pivots)
- [x] Arcade kinematic movement: `W/S` drive with accel/decel curves, `A/D` hull rotation
- [x] Turret yaw follows mouse independently of hull; gun elevation −5°…+15°
- [x] Boost on `Shift` (speed, duration, cooldown)
- [x] Stats in a tunable config object (`src/entities/tankConfig.ts`)

### Cameras (PRD §5.3)
- [x] Third-person spring-arm chase cam following turret aim, smoothed
- [x] Camera collision: arm shortens instead of clipping through buildings
- [x] First-person gunner cam at the mantlet, 2× zoom on right-click
- [x] `V` toggle with < 200 ms smooth blend

### Shooting
- [x] Shell projectile with tracer, slight gravity arc, 0.8 s reload
- [x] Projectile pool
- [x] Swept-sphere collision vs ground and boxes; impact spark placeholder

### Test city
- [x] Flat ground plane, road grid, ~20 box "buildings" with collision
- [x] Basic collision system: tile-grid broadphase, tank circles vs prop boxes; tank slides along obstacles

### Minimal HUD
- [x] Crosshair with reload ring, FPS counter (dev only)

## Out of scope
Enemies, damage/HP, destruction, menus, audio.

## Acceptance criteria
- Player can drive, rotate the hull and aim the turret independently.
- `V` switches cameras smoothly; TP camera never clips through buildings.
- Shells fly visibly, arc slightly, and stop on buildings/ground.
- Tank cannot pass through buildings and slides along walls.
- Runs at 60 FPS in the test city; `npm run build` and `npm test` pass.

## Tests (Vitest)
- Fixed-timestep accumulator logic
- Tank kinematics (accel/decel, turn rate clamps)
- Circle vs box, circle vs circle and sphere-sweep collision helpers
