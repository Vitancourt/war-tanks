import { SHELL_GRAVITY, SHELL_SPEED } from '../config';

/** Predicts where to aim so a shell travelling at `speed` meets a target moving at constant velocity. */
export function leadTarget(
  sx: number,
  sz: number,
  tx: number,
  tz: number,
  tvx: number,
  tvz: number,
  speed = SHELL_SPEED,
): { x: number; z: number; t: number } {
  const dx = tx - sx;
  const dz = tz - sz;
  const a = tvx * tvx + tvz * tvz - speed * speed;
  const b = 2 * (dx * tvx + dz * tvz);
  const c = dx * dx + dz * dz;
  let t: number;
  if (Math.abs(a) < 1e-6) t = c > 0 && b !== 0 ? -c / b : 0;
  else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) t = Math.sqrt(c) / speed;
    else {
      const r1 = (-b - Math.sqrt(disc)) / (2 * a);
      const r2 = (-b + Math.sqrt(disc)) / (2 * a);
      t = Math.min(...[r1, r2].filter((r) => r > 0));
      if (!isFinite(t)) t = Math.sqrt(c) / speed;
    }
  }
  if (!(t >= 0)) t = 0;
  return { x: tx + tvx * t, z: tz + tvz * t, t };
}

/** Low-arc elevation needed to hit a point `dist` metres away at height difference `dy`. */
export function ballisticPitch(dist: number, dy = 0, speed = SHELL_SPEED, g = SHELL_GRAVITY): number {
  if (dist < 1e-3) return 0;
  const v2 = speed * speed;
  const disc = v2 * v2 - g * (g * dist * dist + 2 * dy * v2);
  if (disc < 0) return Math.PI / 4;
  return Math.atan((v2 - Math.sqrt(disc)) / (g * dist));
}
