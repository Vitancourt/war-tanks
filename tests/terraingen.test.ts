import { describe, expect, it } from 'vitest';
import { generateTerrain } from '../src/world/terraingen';
import { HeightTerrain, MAX_SLOPE } from '../src/world/terrain';

const P = { cols: 96, rows: 64, tile: 5 };
const gen = (seed: number) => generateTerrain({ ...P, seed });

/** Flood fill over tile grid using terrain.tileCost; returns visited set. */
function flood(t: HeightTerrain, start: [number, number], cols: number, rows: number): Set<number> {
  const seen = new Set<number>([start[1] * cols + start[0]]);
  const q = [start];
  while (q.length) {
    const [c, r] = q.pop()!;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const k = nr * cols + nc;
      if (seen.has(k) || !Number.isFinite(t.tileCost(nc, nr))) continue;
      seen.add(k);
      q.push([nc, nr]);
    }
  }
  return seen;
}

describe('generateTerrain', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = gen(5).terrain.heights;
    const b = gen(5).terrain.heights;
    const c = gen(6).terrain.heights;
    expect(Array.from(a.slice(0, 500))).toEqual(Array.from(b.slice(0, 500)));
    expect(Array.from(a)).not.toEqual(Array.from(c));
  });

  it('has the expected grid and a flooded river', () => {
    const { terrain, meta } = gen(1);
    expect(terrain.nx).toBe(193);
    expect(terrain.nz).toBe(129);
    const mid = meta.river[Math.floor(meta.river.length / 2)];
    expect(terrain.isWater(mid.x, mid.z)).toBe(true);
    expect(terrain.depthAt(mid.x, mid.z)).toBeGreaterThan(1.5);
  });

  it('heightAt reproduces stored vertices and normals are unit length', () => {
    const { terrain } = gen(2);
    const h = terrain.halfWidthForTest;
    for (const [i, j] of [[10, 10], [100, 60], [150, 100]]) {
      const x = i * terrain.cell - h.x;
      const z = j * terrain.cell - h.z;
      expect(terrain.heightAt(x, z)).toBeCloseTo(terrain.heights[j * terrain.nx + i], 4);
      const n = terrain.normalAt(x, z, [0, 0, 0]);
      expect(Math.hypot(...n)).toBeCloseTo(1, 5);
    }
  });

  it.each([1, 2, 3, 7, 11, 23, 42, 99])('seed %i: river is uncrossable without the bridge, crossable with it', (seed) => {
    const { terrain, meta } = gen(seed);
    const west: [number, number] = [8, Math.round(P.rows / 2)];
    const startOk = (c: number, r: number) => Number.isFinite(terrain.tileCost(c, r));
    // Pick a free start tile on each bank.
    const eastCol = P.cols - 9;
    let r0 = west[1];
    while (!startOk(west[0], r0)) r0++;
    let r1 = west[1];
    while (!startOk(eastCol, r1)) r1++;
    const reach = flood(terrain, [west[0], r0], P.cols, P.rows);
    expect(reach.has(r1 * P.cols + eastCol)).toBe(true);

    // Remove the deck: the same map must split in two.
    const noDeck = new HeightTerrain({
      cols: P.cols, rows: P.rows, tile: P.tile, cell: terrain.cell,
      heights: terrain.heights, waterY: terrain.waterY, deck: [],
    });
    const reach2 = flood(noDeck, [west[0], r0], P.cols, P.rows);
    expect(reach2.has(r1 * P.cols + eastCol)).toBe(false);
    expect(meta.deck.y).toBeCloseTo(terrain.waterY + 3);
  });

  it('bridge deck is at deck height and approaches are climbable', () => {
    const { terrain, meta } = gen(3);
    const d = meta.deck;
    expect(terrain.groundY(meta.bridgeX, meta.bridgeZ)).toBeCloseTo(d.y);
    // Walk the centreline from 40 m west of the deck to 40 m east: slope never exceeds MAX_SLOPE.
    for (let x = d.x0 - 40; x < d.x1 + 40; x += 1) {
      if (x >= d.x0 && x <= d.x1) continue;
      expect(terrain.slopeAt(x, meta.bridgeZ)).toBeLessThan(MAX_SLOPE);
    }
    // No step where the ground meets the deck.
    expect(Math.abs(terrain.heightAt(d.x0 - 0.01, meta.bridgeZ) - d.y)).toBeLessThan(0.3);
    expect(Math.abs(terrain.heightAt(d.x1 + 0.01, meta.bridgeZ) - d.y)).toBeLessThan(0.3);
  });

  it('raycast and surfaceHit see hills, the deck and the water surface', () => {
    const { terrain, meta } = gen(4);
    const d = meta.deck;
    // From above straight down onto the deck.
    const t = terrain.raycast(meta.bridgeX, d.y + 10, meta.bridgeZ, 0, -1, 0, 50)!;
    expect(d.y + 10 - t).toBeCloseTo(d.y, 0);
    // Under the span is open, between the bed and the deck underside.
    expect(terrain.surfaceHit(meta.bridgeX, d.y - 1.5, meta.bridgeZ)).toBe(false);
    // Shell dropping into the river hits the surface.
    const r = meta.river[Math.floor(meta.river.length / 3)];
    if (Math.abs(r.z - meta.bridgeZ) > 12) expect(terrain.surfaceHit(r.x, terrain.waterY - 0.1, r.z)).toBe(true);
    expect(terrain.raycast(0, 100, 0, 0, 1, 0, 50)).toBeNull();
  });
});
