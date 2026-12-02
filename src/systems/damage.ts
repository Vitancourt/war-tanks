import type { ArmorTable } from '../config';
import { wrapAngle, yawTo } from '../core/math';

export type Facing = 'front' | 'side' | 'rear';

/**
 * Which armor face was hit. `fromX/fromZ` is the direction from the target toward the attacker
 * (i.e. the reverse of the shell's travel direction).
 */
export function armorFacing(hullYaw: number, fromX: number, fromZ: number): Facing {
  const a = Math.abs(wrapAngle(yawTo(fromX, fromZ) - hullYaw));
  if (a <= Math.PI / 4) return 'front';
  if (a >= (3 * Math.PI) / 4) return 'rear';
  return 'side';
}

export const applyArmor = (damage: number, armor: ArmorTable, facing: Facing): number =>
  damage * armor[facing];

/** Linear falloff from full damage at the centre to 50% at the edge; zero outside the radius. */
export function splashDamage(base: number, radius: number, dist: number): number {
  if (dist >= radius) return 0;
  return base * (1 - 0.5 * (dist / radius));
}
