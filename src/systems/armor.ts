import type { Rng } from '../core/rng';
import { tankDims, type TankDims, type TankKind } from '../entities/tankShapes';

/**
 * Zoned tank armor, modelled on real tank protection and World of Tanks' rules:
 * - effective thickness = nominal / cos(impact angle), after ~5° normalization for AP rounds;
 * - shells ricochet above 70° unless the caliber overmatches the plate (> 3× its thickness);
 * - penetration and damage each roll ±25%;
 * - weak spots (lower front plate, cupola, sides, rear, engine deck, turret ring) and spaced
 *   track armor; penetrations can cause critical damage depending on where they land.
 */
export type ArmorZone =
  | 'upperFront'
  | 'lowerFront'
  | 'side'
  | 'rear'
  | 'roof'
  | 'engineDeck'
  | 'turretFront'
  | 'mantlet'
  | 'turretSide'
  | 'turretRear'
  | 'turretRoof'
  | 'cupola'
  | 'tracks';

export interface ArmorProfile {
  /** Nominal plate thickness per zone (mm). */
  plates: Record<ArmorZone, number>;
  /** Slopes from vertical (degrees). */
  glacis: number;
  lowerPlate: number;
  turretFront: number;
}

const plates = (
  upperFront: number,
  lowerFront: number,
  side: number,
  rear: number,
  roof: number,
  engineDeck: number,
  turretFront: number,
  mantlet: number,
  turretSide: number,
  turretRear: number,
  turretRoof: number,
  cupola: number,
  tracks: number,
): Record<ArmorZone, number> => ({
  upperFront,
  lowerFront,
  side,
  rear,
  roof,
  engineDeck,
  turretFront,
  mantlet,
  turretSide,
  turretRear,
  turretRoof,
  cupola,
  tracks,
});

export const ARMOR_PROFILES: Record<TankKind, ArmorProfile> = {
  // Medium tank: strong sloped glacis and turret face; weak lower plate, sides and rear.
  player: {
    plates: plates(80, 55, 45, 30, 20, 15, 100, 140, 60, 40, 20, 35, 20),
    glacis: 60,
    lowerPlate: 25,
    turretFront: 15,
  },
  scout: {
    plates: plates(35, 25, 20, 15, 10, 8, 35, 50, 25, 15, 10, 15, 15),
    glacis: 55,
    lowerPlate: 30,
    turretFront: 10,
  },
  brawler: {
    plates: plates(70, 50, 40, 25, 15, 12, 90, 120, 50, 35, 15, 30, 20),
    glacis: 55,
    lowerPlate: 25,
    turretFront: 15,
  },
  // Heavy: nearly impenetrable from the front except the lower plate and cupola.
  heavy: {
    plates: plates(120, 90, 80, 50, 30, 20, 180, 220, 110, 70, 35, 55, 25),
    glacis: 55,
    lowerPlate: 20,
    turretFront: 10,
  },
  // Tank destroyer: good gun, paper-thin sides and rear.
  hunter: {
    plates: plates(90, 50, 35, 20, 15, 10, 110, 130, 35, 25, 15, 25, 20),
    glacis: 60,
    lowerPlate: 30,
    turretFront: 20,
  },
};

export const ZONE_LABEL: Record<ArmorZone, string> = {
  upperFront: 'upper front plate',
  lowerFront: 'lower front plate',
  side: 'side',
  rear: 'rear',
  roof: 'hull roof',
  engineDeck: 'engine deck',
  turretFront: 'turret front',
  mantlet: 'gun mantlet',
  turretSide: 'turret side',
  turretRear: 'turret rear',
  turretRoof: 'turret roof',
  cupola: 'commander cupola',
  tracks: 'tracks',
};

export interface Shell {
  /** Base penetration (mm). */
  pen: number;
  /** Caliber (mm), for overmatch. */
  caliber: number;
}

export interface TankPose {
  x: number;
  z: number;
  yaw: number;
  turretYaw: number;
  /** Ground height under the hull; hit boxes are built relative to it. Defaults to 0. */
  y?: number;
}

export type Vec3 = [number, number, number];

export interface ArmorHit {
  zone: ArmorZone;
  /** Fraction along the tested segment where it entered the armor. */
  t: number;
  /** Entry point in world space. */
  point: Vec3;
  /** Outward plate normal, in the hull's local frame. */
  normal: Vec3;
  /** Shell direction in the hull's local frame (unit). */
  dir: Vec3;
  /** Entry point in the hull's local frame, and the hull half-length (for fore/aft position). */
  local: Vec3;
  halfL: number;
  thickness: number;
}

/** World → tank-local (rotate about Y by -yaw). Forward is -Z in both. */
function toLocal(x: number, z: number, yaw: number): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x * c - z * s, x * s + z * c];
}

interface Box {
  min: Vec3;
  max: Vec3;
}

/** Slab test of a local segment against an axis-aligned box: entry t and the entered face. */
function slab(o: Vec3, d: Vec3, b: Box): { t: number; axis: number; sign: number } | null {
  let tmin = 0;
  let tmax = 1;
  let axis = -1;
  let sign = 0;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < b.min[a] || o[a] > b.max[a]) return null;
      continue;
    }
    let t1 = (b.min[a] - o[a]) / d[a];
    let t2 = (b.max[a] - o[a]) / d[a];
    let s = -1; // entering through the min face
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = a;
      sign = s;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (axis < 0) return null; // segment starts inside the box
  return { t: tmin, axis, sign };
}

const deg = Math.PI / 180;

/**
 * Finds where a segment p0→p1 first hits a tank's armor (hull, tracks or turret boxes) and which
 * zone it struck. Returns null on a miss.
 */
export function intersectTank(
  p0: Vec3,
  p1: Vec3,
  pose: TankPose,
  kind: TankKind,
  scale = 1,
): ArmorHit | null {
  const dims: TankDims = tankDims(kind, scale);
  const prof = ARMOR_PROFILES[kind];
  // Hull-local segment.
  const [ax, az] = toLocal(p0[0] - pose.x, p0[2] - pose.z, pose.yaw);
  const [bx, bz] = toLocal(p1[0] - pose.x, p1[2] - pose.z, pose.yaw);
  const gy = pose.y ?? 0;
  const o: Vec3 = [ax, p0[1] - gy, az];
  const d: Vec3 = [bx - ax, p1[1] - p0[1], bz - az];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const dir: Vec3 = [d[0] / len, d[1] / len, d[2] / len];

  const h = dims.hull;
  const tr = dims.track;
  const hullBox: Box = { min: [-h.halfW, h.y0, -h.halfL], max: [h.halfW, h.y1, h.halfL] };
  const trackL: Box = { min: [-tr.outer, 0.05, -tr.halfL], max: [-tr.inner, tr.y1, tr.halfL] };
  const trackR: Box = { min: [tr.inner, 0.05, -tr.halfL], max: [tr.outer, tr.y1, tr.halfL] };

  // Turret-local segment (rotated relative to the hull).
  const rel = pose.turretYaw - pose.yaw;
  const [tax, taz] = toLocal(ax, az, rel);
  const [tbx, tbz] = toLocal(bx, bz, rel);
  const to: Vec3 = [tax, p0[1] - gy, taz];
  const td: Vec3 = [tbx - tax, p1[1] - p0[1], tbz - taz];
  const t = dims.turret;
  const turretBox: Box = { min: [-t.halfW, t.y0, -t.halfL], max: [t.halfW, t.y1, t.halfL] };

  type Cand = { t: number; axis: number; sign: number; part: 'hull' | 'trackL' | 'trackR' | 'turret' };
  const cands: Cand[] = [];
  for (const [part, box, oo, dd] of [
    ['hull', hullBox, o, d],
    ['trackL', trackL, o, d],
    ['trackR', trackR, o, d],
    ['turret', turretBox, to, td],
  ] as const) {
    const r = slab(oo, dd, box);
    if (r) cands.push({ ...r, part });
  }
  if (cands.length === 0) return null;
  const hit = cands.reduce((a, b) => (b.t < a.t ? b : a));
  const point: Vec3 = [
    p0[0] + (p1[0] - p0[0]) * hit.t,
    p0[1] + (p1[1] - p0[1]) * hit.t,
    p0[2] + (p1[2] - p0[2]) * hit.t,
  ];
  const lp: Vec3 = [o[0] + d[0] * hit.t, o[1] + d[1] * hit.t, o[2] + d[2] * hit.t];

  let zone: ArmorZone;
  let normal: Vec3;
  if (hit.part === 'trackL' || hit.part === 'trackR') {
    zone = 'tracks';
    normal = [hit.part === 'trackL' ? -1 : 1, 0, 0];
  } else if (hit.part === 'hull') {
    if (hit.axis === 2 && hit.sign < 0) {
      const upper = lp[1] > h.y0 + (h.y1 - h.y0) * 0.45;
      zone = upper ? 'upperFront' : 'lowerFront';
      const s = (upper ? prof.glacis : prof.lowerPlate) * deg;
      normal = upper ? [0, Math.sin(s), -Math.cos(s)] : [0, -Math.sin(s), -Math.cos(s)];
    } else if (hit.axis === 2) {
      zone = 'rear';
      normal = [0, 0, 1];
    } else if (hit.axis === 0) {
      zone = 'side';
      normal = [hit.sign, 0, 0];
    } else {
      zone = lp[2] > 0 ? 'engineDeck' : 'roof';
      normal = [0, hit.sign, 0];
    }
  } else {
    // Turret, in turret-local coordinates; normals rotated back into the hull frame below.
    const tp: Vec3 = [to[0] + td[0] * hit.t, to[1] + td[1] * hit.t, to[2] + td[2] * hit.t];
    // The box top extends above the roof line only to cover the cupola: anything hit up there
    // in line with the cupola (from any side) is the cupola.
    const aboveRoof = tp[1] > t.y1 - 0.25;
    const nearCupola =
      Math.abs(tp[0] - dims.cupola.x) < dims.cupola.r &&
      (hit.axis !== 1 || Math.hypot(tp[0] - dims.cupola.x, tp[2] - dims.cupola.z) < dims.cupola.r);
    let n: Vec3;
    if (nearCupola && aboveRoof) {
      zone = 'cupola';
      n = hit.axis === 1 ? [0, 1, 0] : hit.axis === 0 ? [hit.sign, 0, 0] : [0, 0, hit.sign];
    } else if (hit.axis === 2 && hit.sign < 0) {
      const mantlet = Math.abs(tp[0]) < t.halfW * 0.42 && tp[1] < t.y0 + (t.y1 - t.y0) * 0.75;
      zone = mantlet ? 'mantlet' : 'turretFront';
      const s = mantlet ? 0 : prof.turretFront * deg;
      n = [0, Math.sin(s), -Math.cos(s)];
    } else if (hit.axis === 2) {
      zone = 'turretRear';
      n = [0, 0, 1];
    } else if (hit.axis === 0) {
      zone = 'turretSide';
      n = [hit.sign, 0, 0];
    } else {
      zone = 'turretRoof';
      n = [0, hit.sign, 0];
    }
    // turret-local → hull-local: rotate by +rel.
    const c = Math.cos(rel);
    const sn = Math.sin(rel);
    normal = [n[0] * c + n[2] * sn, n[1], -n[0] * sn + n[2] * c];
  }
  return { zone, t: hit.t, point, normal, dir, local: lp, halfL: h.halfL, thickness: prof.plates[zone] };
}

export type ShotResult = 'ricochet' | 'noPen' | 'pen' | 'tracks';
export type Crit = 'ammo' | 'engine' | 'fire' | 'turret' | 'tracks' | 'crew';

export interface ShotOutcome {
  result: ShotResult;
  zone: ArmorZone;
  /** Effective thickness the shell had to beat (mm). */
  effective: number;
  /** Impact angle from the plate normal (degrees). */
  angle: number;
  /** Multiplier on the shell's damage (0 when it didn't penetrate). */
  damageMult: number;
  crit: Crit | null;
}

export const RICOCHET_ANGLE = 70;
export const NORMALIZATION = 5;
export const OVERMATCH = 3;
export const ROLL = 0.25;

/** Impact geometry shared by the resolver and the aiming preview. */
function geometry(hit: ArmorHit, shell: Shell, plates: Record<ArmorZone, number>) {
  const [nx, ny, nz] = hit.normal;
  const cos = Math.min(1, Math.max(1e-3, -(hit.dir[0] * nx + hit.dir[1] * ny + hit.dir[2] * nz)));
  const angle = Math.acos(cos) / deg;
  const thickness = hit.zone === 'tracks' ? plates.tracks + plates.side : hit.thickness;
  const overmatch = shell.caliber > OVERMATCH * hit.thickness;
  const ricochet = angle > RICOCHET_ANGLE && !overmatch;
  const effective = thickness / Math.cos(Math.max(0, angle - NORMALIZATION) * deg);
  return { angle, effective, ricochet };
}

/** Resolves a hit: ricochet, failed penetration, track absorption or penetration with crits. */
export function resolveShot(hit: ArmorHit, shell: Shell, kind: TankKind, rng: Rng): ShotOutcome {
  const { angle, effective, ricochet } = geometry(hit, shell, ARMOR_PROFILES[kind].plates);
  const base = { zone: hit.zone, effective, angle };
  if (ricochet) return { ...base, result: 'ricochet', damageMult: 0, crit: null };
  const pen = shell.pen * rng.range(1 - ROLL, 1 + ROLL);
  if (pen < effective) {
    if (hit.zone === 'tracks')
      return { ...base, result: 'tracks', damageMult: 0, crit: rng.chance(0.6) ? 'tracks' : null };
    return { ...base, result: 'noPen', damageMult: 0, crit: null };
  }
  let damageMult = rng.range(1 - ROLL, 1 + ROLL);
  let crit: Crit | null = null;
  switch (hit.zone) {
    case 'tracks':
      damageMult *= 0.8; // spaced armor soaks some of it
      crit = rng.chance(0.6) ? 'tracks' : null;
      break;
    case 'side':
      // Ammunition is stowed mid-hull.
      if (Math.abs(hit.local[2]) < hit.halfL * 0.35 && rng.chance(0.3)) crit = 'ammo';
      else if (rng.chance(0.15)) crit = 'tracks';
      break;
    case 'rear':
    case 'engineDeck':
      crit = rng.chance(0.2) ? 'fire' : rng.chance(0.45) ? 'engine' : null;
      break;
    case 'lowerFront':
      crit = rng.chance(0.25) ? 'engine' : null; // transmission
      break;
    case 'turretSide':
    case 'turretRear':
    case 'turretFront':
      crit = rng.chance(0.25) ? 'turret' : null;
      break;
    case 'cupola':
      damageMult *= 1.15;
      crit = rng.chance(0.5) ? 'crew' : null;
      break;
  }
  return { ...base, result: 'pen', damageMult, crit };
}

export type PenVerdict = 'pen' | 'maybe' | 'noPen' | 'ricochet';

/** Deterministic preview for the aiming reticle: always, sometimes or never penetrates. */
export function previewShot(
  hit: ArmorHit,
  shell: Shell,
  kind: TankKind,
): { verdict: PenVerdict; effective: number } {
  const { effective, ricochet } = geometry(hit, shell, ARMOR_PROFILES[kind].plates);
  if (ricochet) return { verdict: 'ricochet', effective };
  if (shell.pen * (1 - ROLL) >= effective) return { verdict: 'pen', effective };
  if (shell.pen * (1 + ROLL) >= effective) return { verdict: 'maybe', effective };
  return { verdict: 'noPen', effective };
}
