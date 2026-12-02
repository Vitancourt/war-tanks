import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { LEVELS } from '../src/levels';
import { parseLevel } from '../src/world/level';
import { World, type Prop } from '../src/world/world';
import { findPath } from '../src/ai/pathfinding';
import { PROP_HITS } from '../src/config';

function make(map: string[]) {
  return new World(parseLevel({ ...LEVELS[0], map }), new Rng(1));
}

describe('props and destruction', () => {
  it('buildings go intact → damaged → rubble and become passable', () => {
    const w = make(['E...Z', '..B..', 'P..GF']);
    const t = 1 * 5 + 2;
    const b = w.props[t]!;
    const before = w.navVersion;
    expect(w.navCost(t, 1)).toBeGreaterThan(1);
    let n = 0;
    while (b.state !== 'destroyed') {
      w.hitProp(b, 1, false);
      n++;
      if (b.state === 'damaged') expect(b.hits).toBeLessThanOrEqual(b.maxHits / 2);
    }
    expect(n).toBe(b.maxHits);
    expect(w.navVersion).toBeGreaterThan(before);
    expect(w.navCost(t, 1)).toBeLessThan(1.5);
    // Rubble no longer blocks tanks or vision but still gives low cover.
    const pos = { x: b.x, z: b.z };
    w.resolveTank(pos, 1.8, []);
    expect(pos).toEqual({ x: b.x, z: b.z });
    expect(w.lineOfSight(b.x - 8, b.z, b.x + 8, b.z)).toBe(true);
    expect(w.shellHit(b.x, 0.5, b.z)).toBe(b);
    expect(w.shellHit(b.x, 2, b.z)).toBeNull();
  });

  it('opens a new route for pathfinding after a wall is destroyed', () => {
    const w = make(['E...Z', 'XXKXX', 'P..GF']);
    // Ignore breaching: only plain passable tiles count.
    const cost = (t: number) => (w.isBreachable(t) ? Infinity : w.navCost(t, 0));
    const start = 0;
    const goal = 2 * 5 + 0;
    expect(findPath(w.cols, w.rows, cost, start, goal)).toBeNull();
    const wall = w.props[1 * 5 + 2]!;
    w.hitProp(wall, PROP_HITS.barrier, false);
    expect(findPath(w.cols, w.rows, cost, start, goal)).not.toBeNull();
  });

  it('steel only yields to AP shells', () => {
    const w = make(['E.X.Z', '.....', 'P..GF']);
    const s = w.props[2]!;
    expect(w.hitProp(s, 5, false).damaged).toBe(false);
    expect(w.hitProp(s, 2, true).destroyed).toBe(true);
  });

  it('trees block vision while standing', () => {
    const w = make(['E...Z', '..T..', 'P..GF']);
    const tree = w.props[1 * 5 + 2]!;
    expect(w.lineOfSight(tree.x - 10, tree.z, tree.x + 10, tree.z)).toBe(false);
    w.hitProp(tree, 1, false);
    expect(w.lineOfSight(tree.x - 10, tree.z, tree.x + 10, tree.z)).toBe(true);
  });

  it('cars ignite when shot, explode after the fuse, and are found for chain reactions', () => {
    const w = make(['E...Z', '.CC..', 'P..GF']);
    const a = w.props[6]!;
    expect(w.hitProp(a, 1, false).ignited).toBe(true);
    const out: Prop[] = [];
    expect(w.updateFuses(0.5, out)).toHaveLength(0);
    expect(w.updateFuses(1, out)).toEqual([a]);
    expect(a.state).toBe('destroyed');
    const neighbours = w.carsNear(a.x, a.z, 6);
    expect(neighbours.map((p) => p.tile)).toEqual([7]);
  });

  it('tanks crush cars and fell trees instead of being blocked', () => {
    const w = make(['E...Z', '.C...', 'P..GF']);
    const car = w.props[6]!;
    const rammed: Prop[] = [];
    const pos = { x: car.x, z: car.z };
    w.resolveTank(pos, 1.8, rammed);
    expect(rammed).toEqual([car]);
  });

  it('pushes tanks out of buildings', () => {
    const w = make(['E...Z', '..B..', 'P..GF']);
    const b = w.props[7]!;
    const pos = { x: b.x + 2.5, z: b.z };
    expect(w.resolveTank(pos, 1.8, [])).toBe(true);
    expect(pos.x).toBeGreaterThanOrEqual(b.box.maxX + 1.8 - 1e-6);
  });

  it('targets block tanks, take a fixed number of hits, and leave passable rubble', () => {
    const w = make(['E...Z', '..F..', 'P..G.']);
    const f = w.props[7]!;
    expect(w.isObjective(f)).toBe(true);
    expect(w.navCost(f.tile, 1)).toBe(Infinity);
    const pos = { x: f.x + 2, z: f.z };
    expect(w.resolveTank(pos, 1.8, [])).toBe(true);
    for (let i = 1; i < PROP_HITS.objective; i++) expect(w.hitProp(f, 1, false).destroyed).toBe(false);
    expect(w.hitProp(f, 1, false).destroyed).toBe(true);
    expect(w.navCost(f.tile, 1)).toBeLessThan(1.5);
  });

  it('finds foliage cover and open tiles', () => {
    const w = make(['E...Z', '..T..', 'P..GF']);
    const tree = w.props[7]!;
    expect(w.nearFoliage(tree.x + 3, tree.z, 4)).toBe(true);
    expect(w.nearFoliage(tree.x + 9, tree.z, 4)).toBe(false);
    const t = w.openTileNear(w.props[14]!.x, w.props[14]!.z, 2);
    expect(t).not.toBe(14);
    expect(w.navCost(t, 100)).toBeLessThanOrEqual(1.5);
  });
});
