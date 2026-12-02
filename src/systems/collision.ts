export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface Push {
  x: number;
  z: number;
}

/** Returns the displacement that pushes a circle out of an AABB, or null when they don't overlap. */
export function circleVsAabb(cx: number, cz: number, r: number, b: Aabb): Push | null {
  const px = Math.max(b.minX, Math.min(cx, b.maxX));
  const pz = Math.max(b.minZ, Math.min(cz, b.maxZ));
  let dx = cx - px;
  let dz = cz - pz;
  const d2 = dx * dx + dz * dz;
  if (d2 > r * r) return null;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    return { x: (dx / d) * (r - d), z: (dz / d) * (r - d) };
  }
  // Centre inside the box: push out along the axis of least penetration.
  const left = cx - b.minX + r;
  const right = b.maxX - cx + r;
  const top = cz - b.minZ + r;
  const bottom = b.maxZ - cz + r;
  const m = Math.min(left, right, top, bottom);
  dx = m === left ? -left : m === right ? right : 0;
  dz = m === top ? -top : m === bottom ? bottom : 0;
  return { x: dx, z: dz };
}

/** Separation for two overlapping circles: returns the push to apply to circle A (B gets the opposite). */
export function circleVsCircle(
  ax: number,
  az: number,
  ar: number,
  bx: number,
  bz: number,
  br: number,
): Push | null {
  const dx = ax - bx;
  const dz = az - bz;
  const r = ar + br;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  const d = Math.sqrt(d2) || 1e-4;
  const overlap = (r - d) / 2;
  return { x: (dx / d) * overlap, z: (dz / d) * overlap };
}

export const pointInAabb = (x: number, z: number, b: Aabb, pad = 0): boolean =>
  x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad;

/** Swept sphere vs sphere: earliest t in [0,1] along segment p0→p1 where a sphere of radius r touches centre c. */
export function segmentSphere(
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  c: readonly [number, number, number],
  r: number,
): number | null {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const fx = p0[0] - c[0];
  const fy = p0[1] - c[1];
  const fz = p0[2] - c[2];
  const a = dx * dx + dy * dy + dz * dz;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const cc = fx * fx + fy * fy + fz * fz - r * r;
  if (cc <= 0) return 0;
  if (a < 1e-12) return null;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}
