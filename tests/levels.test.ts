import { describe, expect, it } from 'vitest';
import { LEVELS, MAP_SIZE } from '../src/levels';
import { LevelError, parseLevel, type LevelDef } from '../src/world/level';
import { World } from '../src/world/world';
import { Rng } from '../src/core/rng';
import { findPath } from '../src/ai/pathfinding';

const tiny: LevelDef = { ...LEVELS[0], map: ['E.Z', 'GF.', 'P.S'] };

describe('level parsing', () => {
  it('parses insertion, extraction, targets, garrisons, gates and supplies', () => {
    const p = parseLevel(tiny);
    expect(p.playerSpawn).toMatchObject({ col: 0, row: 2 });
    expect(p.extraction).toMatchObject({ col: 2, row: 0 });
    expect(p.objectives).toEqual([{ col: 1, row: 1, ch: 'F' }]);
    expect(p.garrisons).toHaveLength(1);
    expect(p.enemyGates).toHaveLength(1);
    expect(p.supplies).toHaveLength(1);
  });
  it('rejects malformed maps', () => {
    expect(() => parseLevel({ ...tiny, map: ['E.Z', 'GF', 'P.S'] })).toThrow(LevelError);
    expect(() => parseLevel({ ...tiny, map: ['E.?', 'GF.', 'P.Z'] })).toThrow(/unknown tile/);
    expect(() => parseLevel({ ...tiny, map: ['E..', 'GF.', 'P.S'] })).toThrow(/extraction/);
    expect(() => parseLevel({ ...tiny, map: ['E.Z', 'G..', 'P.S'] })).toThrow(/targets/);
    expect(() => parseLevel({ ...tiny, map: ['E.Z', '.F.', 'P.S'] })).toThrow(/garrison/);
    expect(() => parseLevel({ ...tiny, map: ['EPZ', 'GF.', 'P.S'] })).toThrow(/multiple/);
  });

  it.each(LEVELS.map((l, i) => [i + 1, l] as const))('mission %i is valid and completable', (_n, def) => {
    const level = parseLevel(def);
    // Legacy missions are square 32x32; new war-front maps may be larger and non-square.
    expect(level.cols).toBe(def.map[0].length);
    expect(level.rows).toBe(def.map.length);
    if (!def.terrain) {
      expect(level.cols).toBe(MAP_SIZE);
      expect(level.rows).toBe(MAP_SIZE);
    }
    expect(def.briefing.length).toBeGreaterThan(10);
    const world = new World(level, new Rng(def.seed));
    const start = world.tileOf(level.playerSpawn);
    // Without breaching anything, the player can reach extraction, every supply crate and a tile next to
    // every target (so each target can be shot).
    const cost = (t: number) => (world.isBreachable(t) ? Infinity : world.navCost(t, 0));
    const reach = (goal: number) => findPath(world.cols, world.rows, cost, start, goal);
    expect(reach(world.tileOf(level.extraction))).not.toBeNull();
    for (const s of level.supplies) expect(reach(world.tileOf(s))).not.toBeNull();
    for (const o of level.objectives) {
      const t = world.tileOf(o);
      expect(world.isObjective(world.props[t]!)).toBe(true);
      expect(reach(t)).not.toBeNull(); // goal tile is enterable: path ends adjacent to the target
    }
    // Garrisons are posted away from the insertion point.
    for (const g of level.garrisons) expect(level.playerSpawn.row - g.row).toBeGreaterThanOrEqual(8);
  });
});
