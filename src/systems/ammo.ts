/** Finite ammunition for the player's two weapons. */
export class Ammo {
  torpedoes: number;
  bullets: number;

  constructor(
    readonly maxTorpedoes: number,
    readonly maxBullets: number,
  ) {
    this.torpedoes = maxTorpedoes;
    this.bullets = maxBullets;
  }

  useTorpedo(): boolean {
    if (this.torpedoes <= 0) return false;
    this.torpedoes--;
    return true;
  }

  useBullet(): boolean {
    if (this.bullets <= 0) return false;
    this.bullets--;
    return true;
  }

  /** Adds ammo up to capacity; returns true when anything was added. */
  refill(torpedoes: number, bullets: number): boolean {
    const t = Math.min(this.maxTorpedoes, this.torpedoes + torpedoes);
    const b = Math.min(this.maxBullets, this.bullets + bullets);
    const changed = t !== this.torpedoes || b !== this.bullets;
    this.torpedoes = t;
    this.bullets = b;
    return changed;
  }

  get full(): boolean {
    return this.torpedoes === this.maxTorpedoes && this.bullets === this.maxBullets;
  }
}
