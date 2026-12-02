import { MACHINE_GUN } from '../config';

/** Machine-gun heat: each shot adds heat; reaching 1 locks the gun until it has cooled down. */
export class Overheat {
  heat = 0;
  locked = 0;
  private cooldown = 0;

  constructor(private readonly cfg = MACHINE_GUN) {}

  get ready(): boolean {
    return this.locked <= 0 && this.cooldown <= 1e-6;
  }

  /** Attempts a shot; returns true when the gun fired. */
  trigger(): boolean {
    if (!this.ready) return false;
    // Accumulate (rather than reset) so the rate isn't quantised to whole simulation steps.
    this.cooldown += 1 / this.cfg.rate;
    this.heat = Math.min(1, this.heat + this.cfg.heatPerShot);
    if (this.heat >= 1) this.locked = this.cfg.overheatLock;
    return true;
  }

  update(dt: number, firing: boolean): void {
    // Carry at most one step of debt so a held trigger can't bank a burst (e.g. while locked).
    this.cooldown = Math.max(firing ? -dt : 0, this.cooldown - dt);
    if (this.locked > 0) {
      this.locked = Math.max(0, this.locked - dt);
      this.heat = Math.max(0, this.heat - dt / this.cfg.overheatLock);
      return;
    }
    if (!firing) this.heat = Math.max(0, this.heat - this.cfg.coolRate * dt);
  }

  reset(): void {
    this.heat = this.locked = this.cooldown = 0;
  }
}
