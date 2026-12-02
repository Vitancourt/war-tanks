import type { EnemyType } from '../config';

/** Tank proportions in metres (before per-type scale), shared by the 3D model and the armor hit-boxes. */
export interface Shape {
  hull: [number, number, number];
  turret: [number, number, number];
  barrel: number;
  barrelRadius: number;
  skirts: boolean;
  accent: number | null;
}

export const SHAPES: Record<'player' | EnemyType, Shape> = {
  player: {
    hull: [2.6, 0.9, 4.2],
    turret: [1.9, 0.75, 2.1],
    barrel: 3.0,
    barrelRadius: 0.13,
    skirts: false,
    accent: 0xe0c341,
  },
  scout: {
    hull: [2.3, 0.7, 3.8],
    turret: [1.4, 0.6, 1.5],
    barrel: 2.0,
    barrelRadius: 0.1,
    skirts: false,
    accent: null,
  },
  brawler: {
    hull: [2.6, 0.9, 4.2],
    turret: [1.9, 0.75, 2.0],
    barrel: 2.8,
    barrelRadius: 0.13,
    skirts: false,
    accent: null,
  },
  heavy: {
    hull: [2.8, 1.0, 4.4],
    turret: [2.2, 0.9, 2.4],
    barrel: 3.0,
    barrelRadius: 0.17,
    skirts: true,
    accent: null,
  },
  hunter: {
    hull: [2.4, 0.8, 4.4],
    turret: [1.5, 0.6, 2.2],
    barrel: 4.2,
    barrelRadius: 0.11,
    skirts: false,
    accent: 0x2b2b2b,
  },
};

export type TankKind = 'player' | EnemyType;

/** Hull, track and turret boxes in tank-local space (forward = -Z), already scaled. */
export interface TankDims {
  hull: { halfW: number; y0: number; y1: number; halfL: number };
  track: { inner: number; outer: number; y1: number; halfL: number };
  turret: { halfW: number; y0: number; y1: number; halfL: number };
  /** Commander cupola / hatch centre on the turret roof (turret-local x, z) and radius. */
  cupola: { x: number; z: number; r: number };
}

export function tankDims(kind: TankKind, scale = 1): TankDims {
  const s = SHAPES[kind];
  const [hw, hh, hl] = s.hull;
  const [tw, th, tl] = s.turret;
  const k = scale;
  return {
    hull: { halfW: (hw / 2) * k, y0: 0.55 * k, y1: (0.55 + hh) * k, halfL: (hl / 2 + 0.35) * k },
    track: { inner: (hw / 2 - 0.2) * k, outer: (hw / 2 + 0.6) * k, y1: 0.9 * k, halfL: (hl / 2 + 0.2) * k },
    turret: { halfW: tw * 0.5 * k, y0: (0.55 + hh) * k, y1: (0.55 + hh + th + 0.2) * k, halfL: tl * 0.5 * k },
    cupola: { x: 0.3 * k, z: 0.3 * k, r: 0.45 * k },
  };
}
