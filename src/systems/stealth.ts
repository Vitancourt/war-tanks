import { STEALTH } from '../config';

export interface Exposure {
  /** Distance from observer to player. */
  distance: number;
  /** Player speed as a fraction of max speed (0…1+). */
  speedRatio: number;
  /** Player is close to standing foliage. */
  inFoliage: boolean;
  night: boolean;
  /** Player fired within the last couple of seconds (muzzle flash). */
  firing: boolean;
}

/**
 * How visible the player is to one observer that has line of sight (0 = invisible).
 * Distance, movement, foliage, darkness and muzzle flashes all matter.
 */
export function visibility(e: Exposure): number {
  if (e.distance > STEALTH.viewRange) return 0;
  const range = 1 - Math.pow(e.distance / STEALTH.viewRange, 1.2) * 0.9;
  const motion = e.speedRatio < 0.05 ? 0.4 : 0.55 + 0.45 * Math.min(1, e.speedRatio);
  let v = range * motion;
  if (e.inFoliage) v *= 0.3;
  if (e.night) v *= 0.6;
  // A muzzle flash gives you away even from cover.
  if (e.firing) v = Math.max(v * 2.5, 1.2);
  return v;
}

/** True when the engine can be heard at this distance. */
export const engineHeard = (distance: number, speedRatio: number): boolean =>
  speedRatio > 0.05 && distance < STEALTH.hearRange * Math.min(1, 0.3 + speedRatio);

/** Whether a direction lies inside an observer's view cone. */
export function inViewCone(facing: number, toTarget: number, halfAngle: number): boolean {
  let d = (toTarget - facing) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= halfAngle;
}

/** One observer's growing awareness of the player: spotted once it reaches 1. */
export class Detection {
  level = 0;

  /**
   * While seen, awareness grows by `detectRate × vis` but still bleeds off at half the decay rate, so
   * a barely visible player (far, still, in cover) never builds up enough to be spotted.
   */
  update(dt: number, seen: boolean, vis: number): void {
    const gain = seen ? STEALTH.detectRate * vis - STEALTH.decayRate * 0.5 : -STEALTH.decayRate;
    this.level = Math.max(0, Math.min(1.5, this.level + gain * dt));
  }

  /** Instant awareness bump (e.g. hearing gunfire nearby). */
  bump(amount: number): void {
    this.level = Math.min(1.5, this.level + amount);
  }

  get spotted(): boolean {
    return this.level >= 1;
  }
}
