/** Bridge deck rectangle (world coordinates). Tanks stand on `y` inside it. */
export interface DeckRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
  axis: 'x' | 'z';
}

/**
 * Pure (no THREE) terrain description. `World` always owns one: legacy maps use `flatTerrain()` so callers
 * never need to branch on whether terrain exists.
 */
export interface Terrain {
  readonly waterY: number;
  readonly deck: readonly DeckRect[];
  /** Raw terrain height. */
  heightAt(x: number, z: number): number;
  /** Height tanks and props stand on: the bridge deck inside a deck rect, terrain elsewhere. */
  groundY(x: number, z: number): number;
  /** Unit surface normal written into `out` as [x, y, z]. */
  normalAt(x: number, z: number, out: [number, number, number]): [number, number, number];
  /** tan(slope angle). */
  slopeAt(x: number, z: number): number;
  /** Downhill-negative gradient (dh/dx, dh/dz) written into `out`. */
  gradientAt(x: number, z: number, out: [number, number]): [number, number];
  isWater(x: number, z: number): boolean;
  /** Water depth above the terrain (0 on land). */
  depthAt(x: number, z: number): number;
  /** True when a circle of radius `r` at (x, z) cannot stand there (deep water, cliffs). */
  blocked(x: number, z: number, r: number): boolean;
  /**
   * Extra navigation cost of a level tile: 0 when flat, a slope penalty when hilly, Infinity when the tile is
   * unreachable (deep water, cliffs) and no deck covers it.
   */
  tileCost(col: number, row: number): number;
  /**
   * Pushes a circle of `radius` at `pos` out of blocked terrain (deep water, cliffs, the rim) in place.
   * Returns true when it moved.
   */
  pushOut(pos: { x: number; z: number }, radius: number): boolean;
  /** True when a point at height y is at or below the ground or inside a deck slab. */
  surfaceHit(x: number, y: number, z: number): boolean;
  /**
   * Distance along the ray (0..maxT) to the first terrain hit, or null. Direction need not be normalised;
   * the returned value is in units of `maxT`'s scale (metres when the direction is a unit vector).
   */
  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxT: number,
  ): number | null;
}

/** Terrain that is flat at y = 0 with no water: reproduces the legacy behaviour exactly. */
export function flatTerrain(): Terrain {
  return {
    waterY: -Infinity,
    deck: [],
    heightAt: () => 0,
    groundY: () => 0,
    normalAt: (_x, _z, out) => {
      out[0] = 0;
      out[1] = 1;
      out[2] = 0;
      return out;
    },
    slopeAt: () => 0,
    gradientAt: (_x, _z, out) => {
      out[0] = 0;
      out[1] = 0;
      return out;
    },
    isWater: () => false,
    depthAt: () => 0,
    blocked: () => false,
    tileCost: () => 0,
    pushOut: () => false,
    surfaceHit: (_x, y) => y <= 0,
    raycast: (_ox, oy, _oz, _dx, dy, _dz, maxT) => {
      if (oy <= 0) return 0;
      if (dy >= 0) return null;
      const t = oy / -dy;
      return t <= maxT ? t : null;
    },
  };
}

/** Steepest slope (tan) a tank may stand on: 32 degrees. */
export const MAX_SLOPE = Math.tan((32 * Math.PI) / 180);
/** Water deeper than this (m) cannot be waded. */
export const WADE_DEPTH = 0.6;

export interface HeightTerrainInit {
  /** Map footprint in tiles and metres per tile; the origin is the map centre. */
  cols: number;
  rows: number;
  tile: number;
  /** Metres between height samples. */
  cell: number;
  /** nx * nz heights, row-major (index = j * nx + i). */
  heights: Float32Array;
  waterY: number;
  deck: DeckRect[];
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Heightfield terrain sampled bilinearly on the same triangulation the render mesh uses. */
export class HeightTerrain implements Terrain {
  readonly waterY: number;
  readonly deck: readonly DeckRect[];
  readonly cell: number;
  readonly nx: number;
  readonly nz: number;
  readonly heights: Float32Array;
  /** Distance (m) from each vertex to the nearest blocked vertex. 0 where blocked. */
  readonly clearance: Float32Array;
  private readonly tile: number;
  /** Half extents (m); exposed for tests and debug overlays. */
  get halfWidthForTest(): { x: number; z: number } {
    return { x: this.halfW, z: this.halfD };
  }
  private readonly halfW: number;
  private readonly halfD: number;

  constructor(init: HeightTerrainInit) {
    this.tile = init.tile;
    this.cell = init.cell;
    this.halfW = (init.cols * init.tile) / 2;
    this.halfD = (init.rows * init.tile) / 2;
    this.nx = Math.round((init.cols * init.tile) / init.cell) + 1;
    this.nz = Math.round((init.rows * init.tile) / init.cell) + 1;
    if (init.heights.length !== this.nx * this.nz) throw new Error('heights size mismatch');
    this.heights = init.heights;
    this.waterY = init.waterY;
    this.deck = init.deck;
    this.clearance = this.buildClearance();
  }

  private onDeck(x: number, z: number): DeckRect | null {
    for (const d of this.deck) if (x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1) return d;
    return null;
  }

  heightAt(x: number, z: number): number {
    const c = this.cell;
    const fx = Math.min(this.nx - 1.000001, Math.max(0, (x + this.halfW) / c));
    const fz = Math.min(this.nz - 1.000001, Math.max(0, (z + this.halfD) / c));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const h = this.heights;
    const n = this.nx;
    const h00 = h[j * n + i];
    const h10 = h[j * n + i + 1];
    const h01 = h[(j + 1) * n + i];
    const h11 = h[(j + 1) * n + i + 1];
    // Diagonal from (i, j) to (i + 1, j + 1).
    return u >= v ? h00 + u * (h10 - h00) + v * (h11 - h10) : h00 + u * (h11 - h01) + v * (h01 - h00);
  }

  groundY(x: number, z: number): number {
    return this.onDeck(x, z)?.y ?? this.heightAt(x, z);
  }

  gradientAt(x: number, z: number, out: [number, number]): [number, number] {
    const e = this.cell;
    out[0] = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    out[1] = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return out;
  }

  normalAt(x: number, z: number, out: [number, number, number]): [number, number, number] {
    const g: [number, number] = [0, 0];
    this.gradientAt(x, z, g);
    const len = Math.hypot(g[0], 1, g[1]);
    out[0] = -g[0] / len;
    out[1] = 1 / len;
    out[2] = -g[1] / len;
    return out;
  }

  slopeAt(x: number, z: number): number {
    const g: [number, number] = [0, 0];
    this.gradientAt(x, z, g);
    return Math.hypot(g[0], g[1]);
  }

  depthAt(x: number, z: number): number {
    return Math.max(0, this.waterY - this.heightAt(x, z));
  }

  isWater(x: number, z: number): boolean {
    return this.depthAt(x, z) > 0.05 && !this.onDeck(x, z);
  }

  /** Bilinear clearance in metres (0 at blocked vertices). */
  clearanceAt(x: number, z: number): number {
    const fx = Math.min(this.nx - 1.000001, Math.max(0, (x + this.halfW) / this.cell));
    const fz = Math.min(this.nz - 1.000001, Math.max(0, (z + this.halfD) / this.cell));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const c = this.clearance;
    const n = this.nx;
    return (
      (c[j * n + i] * (1 - u) + c[j * n + i + 1] * u) * (1 - v) +
      (c[(j + 1) * n + i] * (1 - u) + c[(j + 1) * n + i + 1] * u) * v
    );
  }

  blocked(x: number, z: number, r: number): boolean {
    return this.clearanceAt(x, z) < r;
  }

  tileCost(col: number, row: number): number {
    const t = this.tile;
    const cx = (col + 0.5) * t - this.halfW;
    const cz = (row + 0.5) * t - this.halfD;
    const q = t / 4;
    let slope = 0;
    for (const [dx, dz] of [
      [0, 0],
      [-q, -q],
      [q, -q],
      [-q, q],
      [q, q],
    ]) {
      // Closer to a blocked vertex than to a free one.
      if (this.clearanceAt(cx + dx, cz + dz) < this.cell / 2) return Infinity;
      slope = Math.max(slope, this.slopeAt(cx + dx, cz + dz));
    }
    return 2 * slope;
  }

  pushOut(pos: { x: number; z: number }, radius: number): boolean {
    let moved = false;
    const e = this.cell / 2;
    for (let iter = 0; iter < 4; iter++) {
      const c = this.clearanceAt(pos.x, pos.z);
      if (c >= radius) break;
      // Clearance grows away from blocked ground, so step along its gradient.
      const gx = this.clearanceAt(pos.x + e, pos.z) - this.clearanceAt(pos.x - e, pos.z);
      const gz = this.clearanceAt(pos.x, pos.z + e) - this.clearanceAt(pos.x, pos.z - e);
      const len = Math.hypot(gx, gz);
      if (len < 1e-6) break;
      const push = Math.min(radius - c, this.cell);
      pos.x += (gx / len) * push;
      pos.z += (gz / len) * push;
      moved = true;
    }
    return moved;
  }

  surfaceHit(x: number, y: number, z: number): boolean {
    const d = this.onDeck(x, z);
    if (d && y <= d.y && y >= d.y - 1) return true;
    const h = this.heightAt(x, z);
    if (y <= h) return true;
    // Water surface (rivers are shallow, so shells splash on the surface rather than the bed).
    return !d && h < this.waterY - 0.05 && y <= this.waterY;
  }

  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxT: number,
  ): number | null {
    const len = Math.hypot(dx, dy, dz);
    if (len === 0) return null;
    if (this.surfaceHit(ox, oy, oz)) return 0;
    const step = 1.25 / len;
    let prev = 0;
    for (let t = step; ; t += step) {
      const tt = Math.min(t, maxT);
      if (this.surfaceHit(ox + dx * tt, oy + dy * tt, oz + dz * tt)) {
        let lo = prev;
        let hi = tt;
        for (let k = 0; k < 8; k++) {
          const mid = (lo + hi) / 2;
          if (this.surfaceHit(ox + dx * mid, oy + dy * mid, oz + dz * mid)) hi = mid;
          else lo = mid;
        }
        return hi;
      }
      if (tt >= maxT) return null;
      prev = tt;
    }
  }

  /** A vertex is blocked by deep water, cliffs or the map rim; a deck frees the water under it. */
  isBlockedVertex(i: number, j: number): boolean {
    const x = i * this.cell - this.halfW;
    const z = j * this.cell - this.halfD;
    if (i < 2 || j < 2 || i > this.nx - 3 || j > this.nz - 3) return true;
    if (this.onDeck(x, z)) return false;
    if (this.waterY - this.heights[j * this.nx + i] > WADE_DEPTH) return true;
    return this.slopeAt(x, z) > MAX_SLOPE;
  }

  /** Two-pass chamfer distance transform (metres) over the blocked mask. */
  private buildClearance(): Float32Array {
    const { nx, nz, cell } = this;
    const d = new Float32Array(nx * nz);
    const diag = cell * Math.SQRT2;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) d[j * nx + i] = this.isBlockedVertex(i, j) ? 0 : 1e9;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        let v = d[k];
        if (i > 0) v = Math.min(v, d[k - 1] + cell);
        if (j > 0) {
          v = Math.min(v, d[k - nx] + cell);
          if (i > 0) v = Math.min(v, d[k - nx - 1] + diag);
          if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + diag);
        }
        d[k] = v;
      }
    }
    for (let j = nz - 1; j >= 0; j--) {
      for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i;
        let v = d[k];
        if (i < nx - 1) v = Math.min(v, d[k + 1] + cell);
        if (j < nz - 1) {
          v = Math.min(v, d[k + nx] + cell);
          if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + diag);
          if (i > 0) v = Math.min(v, d[k + nx - 1] + diag);
        }
        d[k] = v;
      }
    }
    return d;
  }
}

export { smooth as smoothstep };
