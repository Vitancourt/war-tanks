# Phase 5 — Polish

> PRD milestone **M5** · Depends on: [Phase 4](phase4.md)

## Goal
Ship quality: complete UI, audio, settings, quality presets, and a performance and balance pass.

## Scope

### HUD (PRD §12)
- [x] Final HUD layout: HP, lives, boost cooldown, bunker HP with under-attack alert, enemy icon row, power-up timers
- [x] FP gunner reticle with range marks
- [x] Hit markers and damage direction indicators
- [x] **Minimap**: top-down view of player, visible enemies, bunker, power-ups; `Tab` to expand

### Menus
- [x] Main Menu, Level Select, Settings, Pause, Level Complete (score breakdown), Game Over, High Scores, How to Play
- [x] Settings: mouse sensitivity, invert Y, volume, graphics quality, FOV — persisted in `localStorage`
- [ ] Key remapping (stretch, not implemented)

### Audio (PRD §14)
- [x] Sound manager on `AudioListener` / `PositionalAudio`
- [x] SFX: engine loop (pitch by speed), turret servo, cannon, shell whizz-by, impacts (metal/concrete/wood), explosions, collapse, pickup, UI
- [x] Procedural synth or CC0 sources; attribution in `docs/CREDITS.md`
- [x] Music: menu theme + battle loop that intensifies with bunker damage (stretch)

### Visual polish (PRD §13)
- [x] Post-processing on High preset: bloom, light vignette
- [x] Final palette pass so the two sides are instantly readable at range

### Performance (PRD §16)
- [x] Low / Medium / High presets: shadows, shadow resolution, particle cap, post-FX, render scale
- [ ] Profile densest level: < 300 draw calls, < 200k triangles (verified: ≤ 208 calls, ≤ 47k tris); 60 FPS on reference laptop still to be measured on real hardware
- [x] Bundle < 5 MB (gzipped JS < 1 MB); load-to-playable < 3 s

### Balance & QA
- [ ] Playtest all 10 levels (simulated with an auto-aim bot; human playtesting pending); tune values in data-driven tables
- [ ] Cross-browser check: Chrome, Firefox, Edge, Safari (only headless Chromium verified so far)
- [ ] Gamepad support (stretch, not implemented)

## Acceptance criteria
- The game holds 60 FPS on the Medium preset on the reference laptop, on the densest level.
- Every menu works with mouse and keyboard; settings persist across reloads.
- Unit tests cover damage, armor facing, the spawn scheduler, A* pathfinding, level parsing, and scoring.
- Full playthrough of levels 1–10 is possible without blockers in all target browsers.
