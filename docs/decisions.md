# Design Decisions

## Physics: custom collision, no Rapier (Phase 3 decision point)
Tanks move on a plane, and destruction is expressed as state changes (intact → damaged → rubble, felled trees, crushed or burnt cars), so no rigid-body simulation is needed. Collision uses:
- circles for tanks against axis-aligned prop boxes on the tile grid (`World.resolveTank`), plus pairwise circle separation between tanks;
- substepped shells (4 substeps, ~0.33 m each) tested against tank spheres and prop boxes with per-state heights (`World.shellHit`);
- cosmetic debris as pooled particles.

This keeps the bundle small (no WASM) and all game logic unit-testable. Revisit Rapier only if physically simulated debris or vehicle dynamics become a goal.

## Navigation grid resolution
The PRD suggested 2 m nav cells. The implementation paths over the 5 m level tiles instead. City props occupy whole tiles, and a 5 m tile comfortably fits a tank (3.6 m wide), so a finer grid would add cost without changing routes. Destructible blockers have a finite, per-tank-type breach cost (low for Heavies). This makes AI shoot through buildings and walls when that's shorter. Destroying a prop bumps `World.navVersion`, and every enemy replans within 0.6 s.

## Behind enemy lines (Phase 6)
The original base-defense loop (protect a bunker from waves) was replaced by strike missions for a lone tank, at the user's request, to make the game more strategic. The key decisions were:
- **Detection with bleed-off:** awareness grows with visibility but always decays a little, so a far, still, concealed tank never gets spotted. Pure accumulation made concealment pointless.
- **Command post as force multiplier:** it relays contacts map-wide and calls reinforcements. Taking it out first is a meaningful strategic choice.
- **No soft-locks:** machine-gun fire can't damage structures, but it slowly wears down targets, so running out of torpedoes never makes a mission impossible.
- **Balance was tuned with an autopilot** that fights head-on. It clears missions 1–2. Later missions are tuned so that a full-district frontal assault fails and stealth play is required.

## Realistic enemy response (playtest feedback: "the enemy tanks come all over me out of nothing")
- **The problem:** gunfire was heard across the whole 120 m map with an accurate position, one sighting radioed every squad, and garrisons abandoned their posts. Every fight became the whole map converging on the player.
- **Garrisons are leashed** to their post. Only patrols and reinforcements hunt the player.
- **Hearing is short-ranged and vague**, scaling with distance. Searchers spread out and advance cautiously.
- **The command post dispatches one patrol at a time,** with a cooldown, instead of every squad. Shouting reaches only squads within 30 m.
- **Reinforcements never appear near or in view of the player.**
- **Measured with a head-on autopilot:** it went from losing every mission from 3 onwards within about 15 s to winning missions 1–3 and 6. In a hide-and-creep test it was never spotted.

## Balance notes
- Enemy gunners fire less accurate "ranging" shots after acquiring a target, and are less accurate against fast-moving targets.
- Artillery needs 10 s to range in on a new target, and warns 2.8 s before impact.
- Scouts have uniform armor, so they stay one-hit kills from any angle. Heavies have a 0.5× front plate.
