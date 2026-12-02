# War Tanks

Tactical 3D tank combat in a destructible city, built with three.js. You are a lone tank behind enemy lines: stay hidden, destroy the targets, and reach extraction alive. See [docs/PRD.md](docs/PRD.md) for the full design and [docs/phases](docs/phases) for the delivery phases.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build to dist/
npm run preview    # serve the production build
npm test           # unit tests (Vitest)
npm run lint       # ESLint + Prettier check
```

## Controls

| Input | Action |
|---|---|
| `W` / `S` | Drive forward / reverse |
| `A` / `D` | Rotate hull |
| Mouse | Look around; the gun aims at what is under the crosshair |
| `1` / `2` / mouse wheel | Select torpedo / machine gun |
| Left click | Fire the selected weapon (hold for the machine gun) |
| Right click (hold) | Sniper view (zoomed gunner sight) |
| `R` (hold, stopped) | Field repair |
| `Z` | Aim (keyboard alternative) |
| `V` | Toggle third-person / gunner view |
| `Shift` | Boost |
| `Tab` | Expand minimap |
| `Esc` | Pause |

## Code map

| Path | Contents |
|---|---|
| `src/core` | Fixed-timestep loop, input, event bus, seeded RNG, math, storage |
| `src/world` | Level format and parser, logical `World` (props, collision, vision, nav costs), city renderer, meshes, lighting |
| `src/entities` | `Tank` and its kinematics |
| `src/ai` | A* pathfinding, aiming, squads (`squad.ts`), state machine (`brain.ts`), per-tank controller |
| `src/systems` | Stealth, mission and reinforcements, artillery, tank modules, ammo, weapons, damage, scoring, projectiles, particles, decals, camera rig, power-ups |
| `src/ui` | HUD, minimap, menus |
| `src/audio` | Procedurally synthesised SFX and music |
| `src/levels` | The 10 mission maps and briefings |
| `src/game.ts` | One mission: ties the systems together |
| `src/main.ts` | Renderer, post-processing, quality presets, app flow |

Game logic (`World`, AI, squads, stealth, mission, damage, scoring) has no rendering dependencies and is covered by the tests in `tests/`.
