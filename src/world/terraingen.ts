import { Rng } from '../core/rng';
import { HeightTerrain, smoothstep, type DeckRect } from './terrain';

export interface TerrainGenParams {
  cols: number;
  rows: number;
  /** Metres per level tile. */
  tile: number;
  seed: number;
  /** Metres between height samples (default 2.5). */
  cell?: number;
}

/** Layout facts the map generator needs to place props around the river and bridge. */
export interface TerrainMeta {
  /** River centreline polyline, world coordinates, ordered north (z min) to south. */
  river: { x: number; z: number; halfWidth: number }[];
  deck: DeckRect;
  /** World x of the river centre where the bridge crosses. */
  bridgeX: number;
  /** World z of the bridge centreline. */
  bridgeZ: number;
}

export interface GeneratedTerrain {
  terrain: HeightTerrain;
  meta: TerrainMeta;
}

const WATER_Y = 0;
const RIVER_DEPTH = 2.5;
const BANK_WIDTH = 22;
const DECK_RISE = 3;
const DECK_HALF_WIDTH = 5;
const RAMP = 16;

/** Seeded 2D value noise on a lattice with smooth interpolation. */
function makeNoise(rng: Rng, size = 64): (x: number, z: number) => number {
  const lat = new Float32Array(size * size);
  for (let i = 0; i < lat.length; i++) lat[i] = rng.next();
  const at = (i: number, j: number) => lat[(((j % size) + size) % size) * size + (((i % size) + size) % size)];
  return (x, z) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const u = smoothstep(x - i);
    const v = smoothstep(z - j);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/**
 * Builds the war-front heightfield: rolling hills, a meandering N-S river and a bridge with graded
 * embankments. Pure and deterministic for a given seed.
 */
export function generateTerrain(p: TerrainGenParams): GeneratedTerrain {
  const rng = new Rng(p.seed);
  const cell = p.cell ?? 2.5;
  const W = p.cols * p.tile;
  const D = p.rows * p.tile;
  const nx = Math.round(W / cell) + 1;
  const nz = Math.round(D / cell) + 1;
  const hills = makeNoise(rng);
  const detail = makeNoise(rng);
  const hx = W / 2;
  const hz = D / 2;

  // River centreline: Catmull-Rom through jittered control points, sampled every ~1 m.
  const riverCx = -W * 0.08;
  const ctrlN = 6;
  const ctrl: { x: number; z: number; hw: number }[] = [];
  for (let k = 0; k < ctrlN + 2; k++) {
    const f = (k - 1) / (ctrlN - 1);
    ctrl.push({
      x: riverCx + (k === 0 || k === ctrlN + 1 ? 0 : rng.range(-0.07, 0.07) * W),
      z: -hz - 20 + f * (D + 40),
      hw: rng.range(11, 14),
    });
  }
  const river: { x: number; z: number; halfWidth: number }[] = [];
  for (let k = 0; k < ctrlN - 1 + 2; k++) {
    const a = ctrl[Math.max(0, k - 1)];
    const b = ctrl[k];
    const c = ctrl[Math.min(ctrl.length - 1, k + 1)];
    const d = ctrl[Math.min(ctrl.length - 1, k + 2)];
    if (k + 1 >= ctrl.length) break;
    const segLen = Math.hypot(c.x - b.x, c.z - b.z);
    const steps = Math.max(1, Math.ceil(segLen));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      river.push({
        x: catmull(a.x, b.x, c.x, d.x, t),
        z: catmull(a.z, b.z, c.z, d.z, t),
        halfWidth: catmull(a.hw, b.hw, c.hw, d.hw, t),
      });
    }
  }

  // Bridge sits where the river crosses a tile boundary near the middle of the map.
  const bridgeZ = Math.round((rng.range(-0.1, 0.1) * D) / p.tile) * p.tile;
  let bridgeX = riverCx;
  let bridgeHw = 12;
  {
    let best = Infinity;
    for (const r of river) {
      const dz = Math.abs(r.z - bridgeZ);
      if (dz < best) {
        best = dz;
        bridgeX = r.x;
        bridgeHw = r.halfWidth;
      }
    }
  }
  const deckY = WATER_Y + DECK_RISE;
  const span = bridgeHw + BANK_WIDTH * 0.6;
  const deck: DeckRect = {
    x0: bridgeX - span,
    x1: bridgeX + span,
    z0: bridgeZ - DECK_HALF_WIDTH,
    z1: bridgeZ + DECK_HALF_WIDTH,
    y: deckY,
    axis: 'x',
  };

  const heights = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = i * cell - hx;
      const z = j * cell - hz;
      // Land sits a few metres above the water, with gentle hills and a taller rim.
      let base =
        WATER_Y +
        5 +
        (hills(x / 90 + 7, z / 90 + 3) - 0.5) * 6.4 +
        (detail(x / 28 + 1, z / 28 + 5) - 0.5) * 2;
      const edge = Math.min(x + hx, hx - x, z + hz, hz - z);
      if (edge < 40) base += (1 - edge / 40) ** 2 * 14;
      // Nearest river sample.
      let dMin = Infinity;
      let hw = 12;
      for (let s = 0; s < river.length; s++) {
        const r = river[s];
        const d = Math.hypot(x - r.x, z - r.z);
        if (d < dMin) {
          dMin = d;
          hw = r.halfWidth;
        }
      }
      let h = base;
      if (dMin <= hw) h = WATER_Y - RIVER_DEPTH * (1 - (dMin / hw) ** 2);
      else if (dMin < hw + BANK_WIDTH) h = WATER_Y + (base - WATER_Y) * smoothstep((dMin - hw) / BANK_WIDTH);
      heights[j * nx + i] = h;
    }
  }

  // Embankments: grade land to deck height at both deck ends, blending back to the hills.
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = i * cell - hx;
      const z = j * cell - hz;
      const lat = Math.abs(z - bridgeZ);
      if (lat > DECK_HALF_WIDTH + 6) continue;
      const out = x < deck.x0 ? deck.x0 - x : x > deck.x1 ? x - deck.x1 : 0;
      if (out > RAMP) continue;
      const wLat = 1 - smoothstep(Math.max(0, lat - DECK_HALF_WIDTH) / 6);
      const wRamp = 1 - smoothstep(out / RAMP);
      const w = wLat * wRamp;
      if (out > 0 || (x >= deck.x0 && x <= deck.x1 && lat <= DECK_HALF_WIDTH)) {
        const k = j * nx + i;
        // Under the span only land (not riverbed) is raised, so the water stays open beneath the deck.
        if (out === 0 && heights[k] < WATER_Y + 0.5) continue;
        heights[k] = heights[k] * (1 - w) + deckY * w;
      }
    }
  }

  const terrain = new HeightTerrain({
    cols: p.cols,
    rows: p.rows,
    tile: p.tile,
    cell,
    heights,
    waterY: WATER_Y,
    deck: [deck],
  });
  return { terrain, meta: { river, deck, bridgeX, bridgeZ } };
}
