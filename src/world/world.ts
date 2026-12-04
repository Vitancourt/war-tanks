import { CAR_EXPLOSION, PROP_HITS, TILE } from '../config';
import type { Rng } from '../core/rng';
import { circleVsAabb, pointInAabb, type Aabb } from '../systems/collision';
import { OBJECTIVE_TILES, type ParsedLevel, type PropKind } from './level';
import { flatTerrain, type Terrain } from './terrain';

export type PropState = 'intact' | 'damaged' | 'destroyed';

export interface Prop {
  tile: number;
  kind: PropKind;
  /** Building size 0 small / 1 medium / 2 tall. */
  size: number;
  x: number;
  z: number;
  box: Aabb;
  height: number;
  hits: number;
  maxHits: number;
  state: PropState;
  /** Cars: seconds until explosion once ignited (-1 = not ignited). */
  fuse: number;
  /** Yaw used for trees falling / car orientation. */
  yaw: number;
  /** Cars crushed by a tank (no explosion). */
  crushed: boolean;
}

export interface HitResult {
  prop: Prop;
  destroyed: boolean;
  ignited: boolean;
  /** False when the shell had no effect (e.g. steel without AP). */
  damaged: boolean;
}

const BUILDING_HEIGHTS = [
  [5, 8],
  [9, 14],
  [16, 26],
];

/** Logical city: tiles, props, collision, vision and navigation. Contains no rendering code. */
export class World {
  readonly cols: number;
  readonly rows: number;
  readonly width: number;
  readonly depth: number;
  readonly props: (Prop | null)[];
  /** Incremented whenever navigation costs change so AI can replan. */
  navVersion = 0;
  /** Per-tile extra cost from the terrain (slope penalty, Infinity for water and cliffs). */
  private readonly terrainCost: Float32Array;
  /** Ground description. Legacy maps use flat terrain so callers never branch on its presence. */
  readonly terrain: Terrain;

  constructor(
    readonly level: ParsedLevel,
    rng: Rng,
    terrain: Terrain = flatTerrain(),
  ) {
    this.terrain = terrain;
    this.cols = level.cols;
    this.rows = level.rows;
    this.width = this.cols * TILE;
    this.depth = this.rows * TILE;
    this.props = new Array(this.cols * this.rows).fill(null);
    this.terrainCost = new Float32Array(this.cols * this.rows);
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) this.terrainCost[r * this.cols + c] = terrain.tileCost(c, r);
    const tall = level.def.district === 'downtown' ? 0.45 : level.def.district === 'suburb' ? 0.05 : 0.15;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const ch = level.tiles[r][c];
        const tile = r * this.cols + c;
        const p = this.makeProp(ch, tile, rng, tall);
        if (p) this.props[tile] = p;
      }
    }
  }

  /** Height of the surface tanks, props and effects rest on at (x, z). Single entry point for ground Y. */
  groundY(x: number, z: number): number {
    return this.terrain.groundY(x, z);
  }

  private makeProp(ch: string, tile: number, rng: Rng, tallChance: number): Prop | null {
    const { x, z } = this.tileCenter(tile);
    const box = (hx: number, hz: number): Aabb => ({
      minX: x - hx,
      maxX: x + hx,
      minZ: z - hz,
      maxZ: z + hz,
    });
    const base = {
      tile,
      x,
      z,
      size: 0,
      state: 'intact' as PropState,
      fuse: -1,
      crushed: false,
    };
    const yaw = rng.pick([0, Math.PI / 2]) + rng.range(-0.15, 0.15);
    switch (ch) {
      case 'B':
      case 'H': {
        const size = ch === 'H' ? 2 : rng.chance(tallChance) ? 2 : rng.chance(0.5) ? 1 : 0;
        const hits = [PROP_HITS.buildingSmall, PROP_HITS.buildingMedium, PROP_HITS.buildingTall][size];
        const [lo, hi] = BUILDING_HEIGHTS[size];
        return {
          ...base,
          kind: 'building',
          size,
          box: box(2.3, 2.3),
          height: rng.range(lo, hi),
          hits,
          maxHits: hits,
          yaw: 0,
        };
      }
      case 'T':
        return {
          ...base,
          kind: 'tree',
          box: box(0.45, 0.45),
          height: rng.range(5, 7.5),
          hits: 1,
          maxHits: 1,
          yaw: rng.range(0, Math.PI * 2),
        };
      case 'C': {
        const along = Math.abs(Math.sin(yaw)) > 0.5;
        return {
          ...base,
          kind: 'car',
          box: along ? box(2.1, 1.0) : box(1.0, 2.1),
          height: 1.5,
          hits: 1,
          maxHits: 1,
          yaw,
        };
      }
      case 'K':
        return {
          ...base,
          kind: 'barrier',
          box: box(2.4, 2.4),
          height: 2.4,
          hits: PROP_HITS.barrier,
          maxHits: PROP_HITS.barrier,
          yaw: 0,
        };
      case 'X':
        return {
          ...base,
          kind: 'steel',
          box: box(2.4, 2.4),
          height: 3,
          hits: PROP_HITS.steel,
          maxHits: PROP_HITS.steel,
          yaw: 0,
        };
      case 'W':
        return {
          ...base,
          kind: 'water',
          box: box(TILE / 2, TILE / 2),
          height: 0,
          hits: Infinity,
          maxHits: Infinity,
          yaw: 0,
        };
      case 'F':
      case 'A':
      case 'R': {
        const kind = OBJECTIVE_TILES[ch];
        const height = kind === 'depot' ? 3.6 : kind === 'artillery' ? 2.2 : 4.5;
        const hits = PROP_HITS.objective;
        return {
          ...base,
          kind,
          box: box(2.3, 2.3),
          height,
          hits,
          maxHits: hits,
          yaw: rng.pick([0, Math.PI / 2]),
        };
      }
      default:
        return null;
    }
  }

  tileCenter(tile: number): { x: number; z: number } {
    const c = tile % this.cols;
    const r = (tile / this.cols) | 0;
    return { x: (c + 0.5) * TILE - this.width / 2, z: (r + 0.5) * TILE - this.depth / 2 };
  }

  tileAt(x: number, z: number): number {
    const c = Math.floor((x + this.width / 2) / TILE);
    const r = Math.floor((z + this.depth / 2) / TILE);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  tileOf(spec: { col: number; row: number }): number {
    return spec.row * this.cols + spec.col;
  }

  isObjective(p: Prop): boolean {
    return p.kind === 'depot' || p.kind === 'artillery' || p.kind === 'radio';
  }

  private solidForTank(p: Prop): boolean {
    switch (p.kind) {
      case 'building':
      case 'barrier':
      case 'steel':
      case 'depot':
      case 'artillery':
      case 'radio':
        return p.state !== 'destroyed';
      case 'water':
        return true;
      default:
        return false;
    }
  }

  /** Props that tanks flatten by driving into them. */
  private rammable(p: Prop): boolean {
    return (p.kind === 'tree' || p.kind === 'car') && p.state === 'intact' && p.fuse < 0;
  }

  blocksVision(p: Prop): boolean {
    switch (p.kind) {
      case 'building':
        return p.state !== 'destroyed';
      case 'tree':
        return p.state === 'intact';
      case 'steel':
        return true;
      case 'depot':
      case 'radio':
        return p.state !== 'destroyed';
      default:
        return false;
    }
  }

  /** Height of a prop's shell-blocking collider, 0 when shells pass. */
  shellHeight(p: Prop): number {
    switch (p.kind) {
      case 'building':
        return p.state === 'intact' ? p.height : p.state === 'damaged' ? p.height * 0.6 : 1.1;
      case 'tree':
        return p.state === 'intact' ? p.height : 0;
      case 'car':
        return p.state === 'intact' ? p.height : 0;
      case 'barrier':
      case 'steel':
        return p.state === 'destroyed' ? 0 : p.height;
      case 'depot':
      case 'artillery':
      case 'radio':
        return p.state === 'destroyed' ? 1.1 : p.height;
      default:
        return 0;
    }
  }

  /** Visual vision/foliage footprint (trees hide a wider area than their trunk). */
  private visionBox(p: Prop): Aabb {
    if (p.kind !== 'tree') return p.box;
    const r = 2.2;
    return { minX: p.x - r, maxX: p.x + r, minZ: p.z - r, maxZ: p.z + r };
  }

  /** Pathfinding cost of entering `tile` for a tank with the given breach cost. */
  navCost(tile: number, breachCost: number): number {
    const tc = this.terrainCost[tile];
    if (tc === Infinity) return Infinity;
    return tc + this.propNavCost(tile, breachCost);
  }

  private propNavCost(tile: number, breachCost: number): number {
    const p = this.props[tile];
    if (!p) return 1;
    if (p.kind === 'tree' || p.kind === 'car') return p.state === 'intact' ? 1.5 : 1;
    if (p.state === 'destroyed') return 1.2;
    if (p.kind === 'water' || p.kind === 'steel' || this.isObjective(p)) return Infinity;
    if (p.kind === 'building' || p.kind === 'barrier') return 1 + breachCost * p.hits;
    return Infinity;
  }

  /** True when the tile holds something a tank must shoot through to pass. */
  isBreachable(tile: number): boolean {
    const p = this.props[tile];
    return !!p && (p.kind === 'building' || p.kind === 'barrier') && p.state !== 'destroyed';
  }

  private nearbyProps(x: number, z: number, radius: number, out: Prop[]): Prop[] {
    out.length = 0;
    const c0 = Math.floor((x - radius + this.width / 2) / TILE);
    const c1 = Math.floor((x + radius + this.width / 2) / TILE);
    const r0 = Math.floor((z - radius + this.depth / 2) / TILE);
    const r1 = Math.floor((z + radius + this.depth / 2) / TILE);
    for (let r = Math.max(0, r0); r <= Math.min(this.rows - 1, r1); r++)
      for (let c = Math.max(0, c0); c <= Math.min(this.cols - 1, c1); c++) {
        const p = this.props[r * this.cols + c];
        if (p) out.push(p);
      }
    return out;
  }

  private scratch: Prop[] = [];

  /**
   * Pushes a tank circle out of solid props and the map edge. Rammable props touched are returned
   * so the caller can fell/crush them. Mutates and returns the position.
   */
  resolveTank(pos: { x: number; z: number }, radius: number, rammed: Prop[]): boolean {
    let hit = false;
    for (let iter = 0; iter < 3; iter++) {
      for (const p of this.nearbyProps(pos.x, pos.z, radius + 0.5, this.scratch)) {
        const push = circleVsAabb(pos.x, pos.z, radius, p.box);
        if (!push) continue;
        if (this.solidForTank(p)) {
          pos.x += push.x;
          pos.z += push.z;
          hit = true;
        } else if (this.rammable(p) && !rammed.includes(p)) rammed.push(p);
      }
    }
    const hw = this.width / 2 - radius;
    const hd = this.depth / 2 - radius;
    if (pos.x < -hw || pos.x > hw || pos.z < -hd || pos.z > hd) hit = true;
    pos.x = Math.max(-hw, Math.min(hw, pos.x));
    pos.z = Math.max(-hd, Math.min(hd, pos.z));
    // Rivers, cliffs and the rim are solid too: slide along them instead of entering.
    if (this.terrain.pushOut(pos, radius)) hit = true;
    return hit;
  }

  /** Returns the prop whose shell collider contains the point, if any. */
  shellHit(x: number, y: number, z: number, ignoreTile = -1): Prop | null {
    const tile = this.tileAt(x, z);
    if (tile < 0) return null;
    // Check the tile and its neighbours: colliders never exceed one tile.
    const c = tile % this.cols;
    const r = (tile / this.cols) | 0;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const cc = c + dc;
        const rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
        const p = this.props[rr * this.cols + cc];
        if (!p || p.tile === ignoreTile) continue;
        if (y <= this.shellHeight(p) && pointInAabb(x, z, p.box)) return p;
      }
    return null;
  }

  /** Line of sight between two points at tank height, blocked by buildings, steel and tree foliage. */
  lineOfSight(ax: number, az: number, bx: number, bz: number, ignoreTile = -1): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const dist = Math.hypot(dx, dz);
    // Hills block sight: the line between two eye points must clear the terrain between them.
    const eyeA = this.terrain.groundY(ax, az) + 2.2;
    const eyeB = this.terrain.groundY(bx, bz) + 2.2;
    const tsteps = Math.ceil(dist / 2.5);
    for (let i = 1; i < tsteps; i++) {
      const t = i / tsteps;
      if (this.terrain.heightAt(ax + dx * t, az + dz * t) > eyeA + (eyeB - eyeA) * t) return false;
    }
    const steps = Math.ceil(dist / 1.0);
    const startTile = this.tileAt(ax, az);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = ax + dx * t;
      const z = az + dz * t;
      const tile = this.tileAt(x, z);
      if (tile < 0) continue;
      const c = tile % this.cols;
      const r = (tile / this.cols) | 0;
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dc;
          const rr = r + dr;
          if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
          const p = this.props[rr * this.cols + cc];
          if (!p || p.tile === ignoreTile || p.tile === startTile || !this.blocksVision(p)) continue;
          if (pointInAabb(x, z, this.visionBox(p))) return false;
        }
    }
    return true;
  }

  /** Fraction (0..1) along a→b before the segment enters a tall solid (used for camera collision). */
  cameraRay(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    const dist = Math.hypot(bx - ax, by - ay, bz - az);
    const steps = Math.max(4, Math.ceil(dist / 0.4));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      const z = az + (bz - az) * t;
      // The perimeter wall bounds the camera as well.
      if (y < 4.2 && (Math.abs(x) > this.width / 2 - 0.6 || Math.abs(z) > this.depth / 2 - 0.6))
        return Math.max(0, (i - 1) / steps);
      if (y < this.terrain.groundY(x, z) + 0.4) return Math.max(0, (i - 1) / steps);
      const tile = this.tileAt(x, z);
      if (tile < 0) continue;
      const p = this.props[tile];
      if (!p || p.kind === 'water' || p.kind === 'car') continue;
      const h = p.kind === 'tree' ? 0 : this.shellHeight(p);
      if (y <= h + 0.5 && pointInAabb(x, z, p.box, 0.4)) return Math.max(0, (i - 1) / steps);
    }
    return 1;
  }

  /**
   * Applies `hits` to a prop. AP shells are required to damage steel.
   * Mutates state; callers emit events.
   */
  hitProp(p: Prop, hits: number, ap: boolean): HitResult {
    const res: HitResult = { prop: p, destroyed: false, ignited: false, damaged: false };
    if (p.state === 'destroyed' || p.kind === 'water') return res;
    if (p.kind === 'steel' && !ap) return res;
    if (p.kind === 'car') {
      if (p.fuse < 0) {
        p.fuse = CAR_EXPLOSION.fuse;
        res.ignited = res.damaged = true;
      }
      return res;
    }
    p.hits = Math.max(0, p.hits - hits);
    res.damaged = true;
    if (p.hits === 0) {
      this.destroy(p);
      res.destroyed = true;
    } else if (p.kind === 'building' && p.hits <= p.maxHits / 2) p.state = 'damaged';
    return res;
  }

  destroy(p: Prop): void {
    if (p.state === 'destroyed') return;
    p.state = 'destroyed';
    p.hits = 0;
    p.fuse = -1;
    this.navVersion++;
  }

  /** Ticks car fuses; returns cars that exploded this step. */
  updateFuses(dt: number, out: Prop[]): Prop[] {
    out.length = 0;
    for (const p of this.props) {
      if (!p || p.kind !== 'car' || p.fuse < 0 || p.state === 'destroyed') continue;
      p.fuse -= dt;
      if (p.fuse <= 0) {
        this.destroy(p);
        out.push(p);
      }
    }
    return out;
  }

  /** Cars within `radius` of a point (for chain reactions). */
  carsNear(x: number, z: number, radius: number): Prop[] {
    return this.nearbyProps(x, z, radius, []).filter(
      (p) => p.kind === 'car' && p.state !== 'destroyed' && Math.hypot(p.x - x, p.z - z) <= radius,
    );
  }

  /** True when standing foliage is within `radius` (hides a tank from observers). */
  nearFoliage(x: number, z: number, radius: number): boolean {
    return this.nearbyProps(x, z, radius, this.scratch).some(
      (p) => p.kind === 'tree' && p.state === 'intact' && Math.hypot(p.x - x, p.z - z) <= radius,
    );
  }

  /** Nearest tile a tank can stand on, searching outward from a point; -1 if none nearby. */
  openTileNear(x: number, z: number, maxRing = 4): number {
    const half = this.width / 2 - TILE / 2;
    const halfZ = this.depth / 2 - TILE / 2;
    const center = this.tileAt(Math.max(-half, Math.min(half, x)), Math.max(-halfZ, Math.min(halfZ, z)));
    if (center < 0) return -1;
    const c0 = center % this.cols;
    const r0 = (center / this.cols) | 0;
    for (let ring = 0; ring <= maxRing; ring++)
      for (let dr = -ring; dr <= ring; dr++)
        for (let dc = -ring; dc <= ring; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
          const c = c0 + dc;
          const r = r0 + dr;
          if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
          const tile = r * this.cols + c;
          if (this.navCost(tile, 100) <= 1.5) return tile;
        }
    return -1;
  }
}
