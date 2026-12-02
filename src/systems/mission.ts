import { TILE, type ObjectiveKind } from '../config';
import type { Rng } from '../core/rng';

export interface Objective {
  tile: number;
  kind: ObjectiveKind;
  x: number;
  z: number;
  destroyed: boolean;
}

export interface Point {
  x: number;
  z: number;
}

/** Mission progress: targets to destroy, then reach extraction. */
export class Mission {
  constructor(
    readonly objectives: Objective[],
    readonly extraction: Point,
  ) {}

  get remaining(): number {
    return this.objectives.filter((o) => !o.destroyed).length;
  }

  get complete(): boolean {
    return this.remaining === 0;
  }

  /** Marks the objective at `tile` destroyed; returns it if it was standing. */
  destroy(tile: number): Objective | null {
    const o = this.objectives.find((x) => x.tile === tile && !x.destroyed);
    if (!o) return null;
    o.destroyed = true;
    return o;
  }

  standing(kind: ObjectiveKind): Objective[] {
    return this.objectives.filter((o) => o.kind === kind && !o.destroyed);
  }

  /** The player extracts by reaching the zone once every target is down. */
  canExtract(x: number, z: number): boolean {
    return this.complete && Math.hypot(x - this.extraction.x, z - this.extraction.z) < TILE * 0.9;
  }
}

/**
 * Enemy reinforcement squads: called in by a standing command post while the enemy is in contact,
 * each after a delay, until the pool runs out.
 */
export class Reinforcements {
  private timer: number;

  constructor(
    public pool: number,
    private readonly delay: [number, number],
    private readonly rng: Rng,
  ) {
    this.timer = rng.range(delay[0], delay[1]);
  }

  /** Returns true when a squad should arrive this step. */
  update(dt: number, inContact: boolean, commandPost: boolean): boolean {
    if (this.pool <= 0 || !inContact || !commandPost) return false;
    this.timer -= dt;
    if (this.timer > 0) return false;
    this.pool--;
    this.timer = this.rng.range(this.delay[0], this.delay[1]);
    return true;
  }

  /** Fuel shortages: each depot destroyed cancels one pending squad. */
  cut(n = 1): void {
    this.pool = Math.max(0, this.pool - n);
  }
}
