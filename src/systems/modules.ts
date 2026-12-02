import { MODULES, type ModuleName } from '../config';
import type { Rng } from '../core/rng';
import type { Facing } from './damage';

export const MODULE_NAMES: ModuleName[] = ['tracks', 'turret', 'engine', 'ammo'];

/** Which module a hit on each armor face tends to damage (weights). */
const EXPOSURE: Record<Facing, Record<ModuleName, number>> = {
  front: { tracks: 0.4, turret: 0.6, engine: 0, ammo: 0 },
  side: { tracks: 0.6, turret: 0.1, engine: 0.2, ammo: 0.1 },
  rear: { tracks: 0.3, turret: 0, engine: 0.7, ammo: 0 },
};

/** Damageable subsystems of the player's tank and the field-repair process. */
export class TankModules {
  readonly damaged: Record<ModuleName, boolean> = {
    tracks: false,
    turret: false,
    engine: false,
    ammo: false,
  };
  repairProgress = 0;

  /** Rolls for module damage from a hit on the given face; returns the module damaged, if any. */
  hit(facing: Facing, rng: Rng): ModuleName | null {
    if (!rng.chance(MODULES.chancePerHit)) return null;
    const weights = EXPOSURE[facing];
    let roll = rng.next();
    for (const m of MODULE_NAMES) {
      roll -= weights[m];
      if (roll < 0) {
        this.damaged[m] = true;
        return m;
      }
    }
    return null;
  }

  get anyDamaged(): boolean {
    return MODULE_NAMES.some((m) => this.damaged[m]);
  }

  get speedMult(): number {
    return this.damaged.tracks ? MODULES.trackSpeedMult : 1;
  }
  get turnMult(): number {
    return this.damaged.tracks ? MODULES.trackTurnMult : 1;
  }
  get turretMult(): number {
    return this.damaged.turret ? MODULES.turretMult : 1;
  }
  get accelMult(): number {
    return this.damaged.engine ? MODULES.engineAccelMult : 1;
  }
  get canBoost(): boolean {
    return !this.damaged.engine;
  }
  get reloadMult(): number {
    return this.damaged.ammo ? MODULES.ammoReloadMult : 1;
  }

  /**
   * Advances a field repair while `holding` and stationary; any movement resets progress.
   * Returns true on the step the repair completes.
   */
  repair(dt: number, holding: boolean, stationary: boolean): boolean {
    if (!this.anyDamaged || !holding || !stationary) {
      this.repairProgress = 0;
      return false;
    }
    this.repairProgress += dt / MODULES.repairTime;
    if (this.repairProgress < 1) return false;
    this.repairAll();
    return true;
  }

  repairAll(): void {
    for (const m of MODULE_NAMES) this.damaged[m] = false;
    this.repairProgress = 0;
  }
}
