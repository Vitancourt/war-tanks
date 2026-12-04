import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/levels';
import { parseLevel } from '../src/world/level';
import { World } from '../src/world/world';
import { Rng } from '../src/core/rng';
import { generateTerrain } from '../src/world/terraingen';
import { Tank } from '../src/entities/tank';

const COLS = 96;
const ROWS = 64;
function bigWorld(seed = 3) {
  const rows = Array.from({ length: ROWS }, () => '.'.repeat(COLS).split(''));
  rows[ROWS - 2][2] = 'P';
  rows[2][COLS - 3] = 'Z';
  rows[10][COLS - 10] = 'F';
  rows[12][COLS - 10] = 'G';
  const def = { ...LEVELS[0], map: rows.map((r) => r.join('')) };
  const gen = generateTerrain({ cols: COLS, rows: ROWS, tile: 5, seed });
  return { world: new World(parseLevel(def), new Rng(1), gen.terrain), gen };
}

/** Minimal stand-in for Tank: groundUpdate only touches position, yaw, radius and the tilt fields. */
function fakeTank(x: number, z: number, yaw: number) {
  return { radius: 1.8, x, z, yaw, y: 0, prevY: 0, pitch: 0, roll: 0, prevPitch: 0, prevRoll: 0, slopeMult: 1, grounded: false };
}
const ground = (t: ReturnType<typeof fakeTank>, w: World) =>
  (Tank.prototype.groundUpdate as (this: unknown, ter: unknown, dt: number) => void).call(t, w.terrain, 0.016);

describe('terrain in the world', () => {
  it('a tank cannot be driven into the river and ends on the bank', () => {
    const { world, gen } = bigWorld();
    const mid = gen.meta.river[Math.floor(gen.meta.river.length * 0.3)];
    // Start on dry land west of the river and push straight east into the water.
    const pos = { x: mid.x - mid.halfWidth - 10, z: mid.z };
    for (let i = 0; i < 120; i++) {
      pos.x += 0.5;
      world.resolveTank(pos, 1.8, []);
    }
    // The hull may wade the shallow rim (< 0.6 m) but never reaches deep water.
    expect(world.terrain.depthAt(pos.x, pos.z)).toBeLessThanOrEqual(0.7);
    expect(world.terrain.blocked(pos.x, pos.z, 1.7)).toBe(false);
    expect(pos.x).toBeLessThan(mid.x - 0.5 * mid.halfWidth);
  });

  it('a tank can cross on the bridge deck', () => {
    const { world, gen } = bigWorld();
    const { deck, bridgeZ } = gen.meta;
    const pos = { x: deck.x0 - 12, z: bridgeZ };
    for (let i = 0; i < 400; i++) {
      pos.x += 0.2;
      world.resolveTank(pos, 1.8, []);
    }
    expect(pos.x).toBeGreaterThan(deck.x1);
    expect(Math.abs(pos.z - bridgeZ)).toBeLessThan(1);
  });

  it('hull follows ground: height matches terrain, nose up when climbing', () => {
    const { world } = bigWorld();
    // Find a spot with a decent slope along +x travel.
    let found = false;
    for (let x = -150; x < 150 && !found; x += 3) {
      const s = world.terrain.slopeAt(x, 80);
      if (s > 0.15 && !world.terrain.blocked(x, 80, 3)) {
        const g: [number, number] = [0, 0];
        world.terrain.gradientAt(x, 80, g);
        // Face uphill: forward = (-sin yaw, -cos yaw) along the gradient.
        const yaw = Math.atan2(-g[0], -g[1]);
        const t = fakeTank(x, 80, yaw);
        ground(t, world);
        expect(t.pitch).toBeGreaterThan(0.05);
        expect(t.slopeMult).toBeLessThan(1);
        expect(Math.abs(t.y - world.groundY(x, 80))).toBeLessThan(1.5);
        // Turning around points it downhill: nose down and faster.
        const d = fakeTank(x, 80, yaw + Math.PI);
        ground(d, world);
        expect(d.pitch).toBeLessThan(-0.05);
        expect(d.slopeMult).toBeGreaterThan(1);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('hills block line of sight, open ground does not', () => {
    const { world } = bigWorld();
    // Scan for two points on either side of a hill crest.
    let blockedSeen = false;
    let openSeen = false;
    for (let z = -100; z <= 100 && !(blockedSeen && openSeen); z += 10) {
      const los = world.lineOfSight(-200, z, -150, z);
      if (los) openSeen = true;
      if (!world.lineOfSight(-200, z, 200, z)) blockedSeen = true;
    }
    expect(openSeen).toBe(true);
    expect(blockedSeen).toBe(true);
  });

  it('nav treats river tiles as impassable and the deck as passable', () => {
    const { world, gen } = bigWorld();
    const { deck, bridgeZ } = gen.meta;
    const col = (x: number) => Math.floor((x + world.width / 2) / 5);
    const row = Math.floor((bridgeZ + world.depth / 2) / 5);
    const mid = gen.meta.river[Math.floor(gen.meta.river.length * 0.3)];
    expect(world.navCost(Math.floor((mid.z + world.depth / 2) / 5) * COLS + col(mid.x), 0)).toBe(Infinity);
    expect(Number.isFinite(world.navCost(row * COLS + col((deck.x0 + deck.x1) / 2), 0))).toBe(true);
  });

  it('flat terrain leaves legacy worlds unchanged', () => {
    const level = parseLevel(LEVELS[0]);
    const w = new World(level, new Rng(LEVELS[0].seed));
    expect(w.groundY(10, 10)).toBe(0);
    expect(w.navCost(0, 0)).toBeLessThan(Infinity);
  });
});
