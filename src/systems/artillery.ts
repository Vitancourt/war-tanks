import { ARTILLERY } from '../config';
import type { Rng } from '../core/rng';

export interface Strike {
  x: number;
  z: number;
  /** Seconds until impact. */
  t: number;
}

/** One enemy artillery battery: fires timed barrages at a reported position. */
export class Battery {
  private cooldown: number;
  private hadTarget = false;

  constructor(
    readonly x: number,
    readonly z: number,
    private readonly rng: Rng,
  ) {
    this.cooldown = 0;
  }

  /**
   * @param target the freshest reported player position, or null when the enemy has no fix
   * @returns a barrage to schedule, or null
   */
  update(dt: number, target: { x: number; z: number } | null): Strike[] | null {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!target) return null;
    if (!this.hadTarget) {
      // First fix: the battery needs time to range in before the opening barrage.
      this.hadTarget = true;
      this.cooldown = ARTILLERY.rangingTime;
    }
    if (this.cooldown > 0) return null;
    if (Math.hypot(target.x - this.x, target.z - this.z) > ARTILLERY.range) return null;
    this.cooldown = this.rng.range(ARTILLERY.interval[0], ARTILLERY.interval[1]);
    const strikes: Strike[] = [];
    for (let i = 0; i < ARTILLERY.shells; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = i === 0 ? this.rng.range(1, 3) : this.rng.range(2, ARTILLERY.spread);
      strikes.push({
        x: target.x + Math.cos(a) * r,
        z: target.z + Math.sin(a) * r,
        t: ARTILLERY.warning + i * 0.4,
      });
    }
    return strikes;
  }
}
