# War Tanks — Product Requirements Document

> Working title. Version 0.2 · 2026-11-30 · Status: Implemented (v1 scope). See [phases](phases/) for delivery history.
> v0.2 replaced the original base-defense design (Command Bunker + enemy waves) with a behind-enemy-lines strike design.

---

## 1. Overview

**Pitch:** You command a lone tank dropped behind enemy lines in a destructible 3D city. Slip past patrols, destroy the targets that keep the enemy fighting, and get out alive. You have one tank, one life, and limited ammunition.

| Item | Value |
|---|---|
| Genre | Tactical arcade tank combat / stealth strike missions |
| Perspective | Third-person chase camera (default) with a toggleable first-person gunner view |
| Mode (v1) | Single-player campaign of 10 missions |
| Platform | Desktop browsers (WebGL2) |
| Tech | Vite + TypeScript + three.js |
| Art | Stylized low-poly, everything generated procedurally (no external assets) |
| Session length | About 3–8 minutes per mission |
| Map | 160 × 160 m city per mission, generated from the mission's seed |

---

## 2. Goals and Non-goals

### Goals
- **Strategic choices** about when to fight, when to hide, which target to hit first, and when to resupply or repair.
- Combat that feels weighty: two weapons, armor facings, module damage, and splash damage.
- A believable enemy: squads that patrol, detect, communicate, hunt, flank and regroup.
- A city that reacts: destructible buildings, trees and cars that change sightlines and routes.
- 60 FPS on mainstream hardware.

### Non-goals (v1)
- Multiplayer, mobile/touch controls, imported 3D assets, a level editor, and realistic ballistics.

---

## 3. Experience Pillars

| Pillar | In practice |
|---|---|
| **Alone and outgunned** | One life per mission. A head-on fight against a whole district fails; you win by choosing fights. |
| **See without being seen** | Enemies must detect you before they can fight. Movement, gunfire, open ground and their view cones matter. |
| **Every round counts** | Torpedoes and machine-gun rounds are finite. Supply crates and caches are worth detours. |
| **Emergent destruction** | Players can blast routes through buildings, use a fuel depot's blast against its guards, or set off chains of burning cars. |

---

## 4. Core Loop

```
Main Menu → Mission Briefing → Deploy → Infiltrate ⇄ Strike targets ⇄ Evade / Fight / Resupply / Repair
                                                   → All targets down → Reach extraction → Debrief (score)
                                     Tank destroyed → Mission failed (retry)
```

1. The briefing lists the mission's targets, time of day and the number of enemy reinforcements.
2. You deploy at the insertion point on the south edge. A brief insertion shield protects the first seconds.
3. You destroy every target: fuel depots (F), artillery batteries (A) and command posts (R).
4. Then you reach the **extraction zone** (Z), marked by a green light column, to win.
5. If your tank is destroyed, the mission fails.

---

## 5. Player Tank

### Controls

| Input | Action |
|---|---|
| `W` / `S` | Drive forward / reverse |
| `A` / `D` | Rotate hull |
| Mouse | Aim the turret and gun elevation (independent of the hull) |
| `1` / `2` / mouse wheel | Select weapon: torpedo (explosive main round with splash damage) / machine gun (rapid fire that overheats; it can't damage structures but slowly wears down targets). Switching takes 0.35 s |
| Left click | Fire the selected weapon (hold for the machine gun) |
| Mouse | Orbit the camera; the gun automatically traverses and elevates to hit whatever is under the crosshair |
| Right click (hold) | Sniper view: zoomed gunner sight, lower mouse sensitivity, machine-gun spread halved |
| `R` (hold, stationary) | Field repair of damaged modules |
| `Z` | Aim (keyboard alternative) |
| `V` | Toggle third-person / gunner view |
| `Shift` | Boost |
| `Tab` | Expand minimap |
| `Esc` | Pause |

### Stats and systems

| System | Value |
|---|---|
| Hull | 160 HP. Armor: front ×0.6, side ×1.0, rear ×1.4 |
| Speed | 12 m/s, or 18 m/s with boost (1.5 s, 6 s cooldown) |
| Torpedo | 50 damage, 0.8 s reload, 15 splash damage within 3.5 m. **20 per mission** |
| Machine gun | 12 rounds/s, 4 damage, overheats after ~1.5 s (2 s lockout). **400 rounds**. Only damages structures by wearing down targets (40 rounds = one torpedo hit) |
| Modules | Torpedo and shell hits have a 35% chance to damage a module, depending on the face hit. **Tracks:** speed ×0.55 and turning ×0.6. **Turret:** traverse ×0.4. **Engine:** no boost and acceleration ×0.6. Holding `R` while stopped for 4 s repairs all modules; moving resets the repair. |

---

### Aiming (World of Tanks style)
- The camera ray through the crosshair finds the aim point (a tank, a prop or the ground). The turret turns toward it, and the gun elevates to the ballistic solution (−8° to +20°).
- **Aiming circle:** drawn where the gun actually points. Its size is the current dispersion: about 0.32 m at 100 m when fully aimed. It grows with hull speed, hull turning, turret traverse and firing, and shrinks over an aim time of 1.6 s. A wounded commander slows this. Shots land randomly inside the circle, biased toward the centre.
- **Penetration indicator:** when the crosshair is on an enemy tank, the circle turns green (always penetrates), yellow (depends on the ±25% penetration roll) or red (won't penetrate or will ricochet). This is computed from the armor zone and angle as seen from your gun.

### Armor and damage
Based on World of Tanks rules and real tank protection:
- **13 zones per tank:** upper and lower front plates, sides, rear, roof, engine deck, turret front, side and rear, mantlet, turret roof, commander cupola, and tracks. Each has a thickness in mm and the front plates are sloped.
- **Effective thickness** is the nominal thickness divided by the cosine of the impact angle, after 5° normalization. Shells ricochet above 70° unless the shell is more than 3× the plate's thickness (overmatch). Penetration and damage each roll ±25%.
- **Weak spots:** the lower front plate, the cupola, the sides and rear, and the engine deck. Tracks act as spaced armor: they absorb shots that can't also get through the side behind them, often knocking the track off.
- **Critical hits on penetration:** an ammo rack hit (side, mid-hull) can detonate an enemy outright and slows the player's reload. Rear and engine-deck hits damage the engine or start a fire. Turret hits jam the turret ring, and cupola hits shake the crew.
- **Shells** (penetration / caliber in mm): player 145/88 (×1.3 with AP Shells), machine gun 20/7.62 (thin armor only), Scout 70/57, Brawler 110/75, Heavy 160/105, Hunter 175/90. The Heavy's glacis (120 mm at 55°, about 209 mm effective) stops the player's gun, so you have to hit its lower plate, cupola or sides.
- Combat callouts appear under the crosshair, for example "Ricochet", "Didn't penetrate", "Penetration — lower front plate −52 · engine hit" and "Your upper front plate held".

## 6. Enemies

| Type | Role | HP | Reload | Sight | Notes | Points |
|---|---|---|---|---|---|---|
| **Scout** | Eyes of the squad | 35 | 2.2 s | ×1.6 | Fast; keeps distance; leads larger squads | 100 |
| **Brawler** | Line tank | 70 | 2.0 s | ×1.0 | Closes to ~20 m; retreats when hurt | 200 |
| **Heavy** | Anchor | 140 | 3.0 s | ×0.7 | 0.5× front armor; pushes in; shoots through buildings | 300 |
| **Hunter** | Long-range flanker | 70 | 3.0 s | ×1.25 | Engages from far; keeps 30 m+; flanks | 400 |

- **Squads** have 2–4 tanks, scaling by mission. **Garrisons** guard the targets, and **patrols** roam the north of the district. **Reinforcement** squads arrive from the north gates (E).
- **Bonus carriers** (25%) drop power-ups when destroyed.

---

## 7. Stealth, Squads and AI

### Detection
- Each enemy tank builds a **detection** level on you while it has line of sight and you are inside its view cone. Unalerted tanks see ±70°; alerted tanks see all around. The maximum view range is 70 m.
- **Visibility** depends on several factors:
  - distance;
  - your speed (being still is best);
  - nearby standing trees (×0.3);
  - night (×0.6);
  - firing within the last 2 s (a muzzle flash is at least 1.2).
- **Detection** grows with visibility but always bleeds off a little. A far, still, concealed tank never gets spotted.
- **Noise:** a moving engine can be heard within ~30 m. Torpedo fire alerts squads within 55 m, and machine-gun fire alerts those within 35 m. Crashing through props is loud. **Hearing gives a direction, not a fix:** the reported position is off by about 35% of the distance (6–30 m), and searchers spread out over that area.
- **You can hear them too:** the nearest enemy tank's engine rumbles, panned to its direction.

### Squad behaviour
- **Squad alert** goes calm → searching (noise or radio report) → engaged (visual contact). An engaged squad falls back to searching 7 s after losing sight, and calms down after 30 s without contact.
- **Squad roles:**
  - **Garrisons** guard a target. They search within 25 m of their post and fight within 40 m, then fall back.
  - **Patrols** roam the enemy-held north and respond to reports.
  - **Reinforcements** hunt you.
- **Contact reports:** an engaged squad shouts to squads within 30 m. While **a command post stands**, it dispatches only the *nearest free patrol* after 5 s, at most once every 25 s. There is no map-wide swarm.
- **Reinforcements** enter at a gate at least 50 m from you and out of your line of sight, with only an approximate idea of where you are.
- **Per-tank states:** patrol (formation, half speed, scanning turret) → search (last known position) → engage (role-specific ranges) → flank (after an 8 s stalemate) → retreat (low HP, or the squad regrouping after losing half its tanks).
- **Accuracy:** enemies lead moving targets. The first two "ranging" shots after acquiring you are less accurate, as are shots at a fast-moving target.

### Target effects
- **Artillery battery:** when any squad has a fresh fix on you (< 3 s old), it fires 3-shell barrages (32 damage, 6 m radius) at your reported position every 12–17 s. It needs 10 s to range in on a new target. **Red rings mark impacts 2.8 s ahead.** Destroying the battery stops the barrages.
- **Command post:** calls reinforcement squads while any squad is in contact, and relays contact reports map-wide. Destroying it stops both.
- **Fuel depot:** a huge secondary blast (70 damage, 10 m radius) that also hits nearby tanks, including yours. Each depot destroyed cancels one reinforcement squad.

---

## 8. Missions and City

- Missions take place on a 120 × 120 m city, built from a 24 × 24 grid of 5 m tiles.
- **Map elements:**
  - roads, parks, buildings and tall buildings;
  - trees, cars, concrete barriers, steel walls and canals;
  - insertion `P`, extraction `Z`, and targets `F`/`A`/`R`;
  - garrisons `G`, reinforcement gates `E` and supply crates `S`.
- **Destruction:**
  - Buildings go intact → damaged → rubble, which tanks can drive over.
  - Trees fall when shot or rammed.
  - Cars can be crushed, or ignite and explode in chains.
  - Barriers take 3 hits. Steel walls can only be damaged by AP shells.
  - Every change updates enemy pathfinding.
- **Supply crates** restore 8 torpedoes, 160 MG rounds and 20 hull. Each crate is single use.
- There are 10 missions across suburb, downtown and docks districts and four times of day, each with its own briefing. Targets and garrisons always start at least 40 m from the insertion point.

---

## 9. Power-ups (bonus carrier drops)

| Power-up | Effect |
|---|---|
| Repair Kit | +50 hull and repairs all modules |
| Ammo Cache | +6 torpedoes, +120 MG rounds |
| Shield | Immune to damage for 10 s |
| Rapid Fire | Halves torpedo reload for 12 s |
| AP Shells | Pierce steel, +50% damage for 15 s |
| Airstrike | 50 damage to every enemy within 70 m |

---

## 10. Scoring

- **Targets:** depot 1000, artillery 1500, command post 1500.
- **Kills:** points per enemy type, ×1.5 for rear-armor kills, plus +10 per prop destroyed.
- **Extraction bonuses:**
  - hull × 10;
  - **stealth** 1500, minus 150 per time a squad spotted you;
  - **time** of 5 per second under 6:00.
- Local top-10 high scores and mission unlocks are stored in `localStorage`.

---

## 11. UI

- **HUD:**
  - weapon selector (1 torpedo / 2 machine gun), with ammo counts and the active weapon highlighted. The crosshair changes per weapon: the ring shows torpedo reload or machine-gun heat, and it tightens while aiming;
  - hull bar, with module chips (red and flashing when damaged) and a repair prompt;
  - boost and MG heat bars;
  - torpedo and MG round counters, shown red when low;
  - target checklist, then "Reach extraction";
  - **stealth indicator** (Hidden / Suspected / Spotted) with the highest enemy detection level;
  - score and kill counter;
  - crosshair with reload ring, gun impact marker, gunner reticle, hit markers and damage direction arcs.
- **Minimap:** north-up. Shows targets (red crosshairs, grey once destroyed), supplies, artillery warnings, extraction (green once active), and enemies you can currently see.
- **Menus:**
  - Main, Mission Select, **Briefing**, How to Play, Settings, Pause;
  - Debrief: targets, kills, hull, stealth and time bonuses;
  - Game Over: retry or menu, plus high-score entry.

---

## 12. Art and Audio

- **Art:** CC0 [Kenney](https://kenney.nl) models for houses, offices, towers, cars and trees (in `public/models/`, licenses included), plus our own procedural tanks, targets, facades and props, all with physically based lighting.
  - Lighting: the mission's sky is rendered into an environment map, so tanks, cars, steel, water and window glass reflect it.
  - War-torn city: shell craters, burnt-out cars, shelled buildings, smoke columns over and beyond the city, drifting ash (and embers at dusk and night), and diesel exhaust from every tank.
  - Post-processing (Medium/High): per time-of-day color grade, vignette and film grain.
  - Tanks: fenders, exhausts, engine grille, spare track links, mantlet, fume extractor and periscope. Parts are merged per material, giving about 10 draw calls per tank.
  - Buildings: facade shader with windows fitted to each building, storefronts, roofs and streetlights.
  - Sky: gradient sky dome with sun and stars.
  - Effects: soft particle smoke and fire, flash lights, scorch marks and rubble piles.
  - Models: detailed cars and trees, the target models, and camo-painted tanks with animated tracks.
  - Quality: Low/Medium/High presets, with bloom and antialiasing on High.
- **Audio:** synthesized with Web Audio:
  - cannon, machine gun, impacts, explosions and collapses;
  - artillery whistle, alarms when spotted, engine and turret hum;
  - a music loop whose intensity follows the stealth status.

---

## 13. Technical Architecture

See [README.md](../README.md) for the code map and [decisions.md](decisions.md) for design decisions. Game rules are pure, unit-tested modules with no rendering code:

| Module | Responsibility |
|---|---|
| `systems/stealth.ts` | Visibility model, hearing, view cones, detection meter |
| `ai/squad.ts`, `ai/brain.ts`, `ai/controller.ts` | Squad alert and memory, per-tank state machine, movement and aiming |
| `systems/mission.ts` | Targets, extraction, reinforcements |
| `systems/artillery.ts` | Battery ranging and barrages |
| `systems/modules.ts`, `systems/ammo.ts`, `systems/weapons.ts` | Module damage and repair, ammunition, MG overheat |

**Performance budget:** under 300 draw calls and under 250k triangles on the densest mission. Measured with all 24 tanks of mission 10 in view, on the generated 160 m map with Kenney models: 289 calls and 223k triangles. Detailed models are only drawn near the camera (buildings within 34 m, cars within 26 m), with lightweight stand-ins beyond. Distant tanks skip shadows.

---

## 14. Acceptance Criteria

- Every mission is completable: tests confirm extraction, supplies and every target are reachable without breaching, and garrisons start at least 40 m from insertion.
- A stationary tank in foliage at ~40 m is never spotted. Driving or firing in view gets detected.
- Destroying a command post stops reinforcements and map-wide relays. Destroying artillery stops barrages. Depot blasts damage nearby tanks.
- Running out of torpedoes never soft-locks a mission: sustained machine-gun fire still wrecks targets.
- An automated autopilot (no stealth play) completes missions 1–2 and loses to a full-district head-on assault later on. This is intended: later missions require stealth.

---

## 15. Open Questions

| Question | Notes |
|---|---|
| Difficulty tuning for human players | Values live in `src/config.ts`; needs playtesting |
| Gamepad and key remapping | Not implemented |
| Persistent upgrades between missions | Out of scope for v1 |
