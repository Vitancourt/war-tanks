import { POWERUPS, type PowerUpKind } from '../config';

/** Timed power-up effects on the player. Instant power-ups are handled by the caller. */
export class ActiveEffects {
  private timers = new Map<PowerUpKind, number>();

  activate(kind: PowerUpKind): void {
    const d = POWERUPS[kind].duration;
    if (d > 0) this.timers.set(kind, d);
  }

  has(kind: PowerUpKind): boolean {
    return (this.timers.get(kind) ?? 0) > 0;
  }

  remaining(kind: PowerUpKind): number {
    return this.timers.get(kind) ?? 0;
  }

  /** Advances timers; returns the effects that expired this step. */
  update(dt: number): PowerUpKind[] {
    const expired: PowerUpKind[] = [];
    for (const [k, t] of this.timers) {
      const n = t - dt;
      if (n <= 0) {
        this.timers.delete(k);
        expired.push(k);
      } else this.timers.set(k, n);
    }
    return expired;
  }

  list(): { kind: PowerUpKind; remaining: number; duration: number }[] {
    return [...this.timers].map(([kind, remaining]) => ({
      kind,
      remaining,
      duration: POWERUPS[kind].duration,
    }));
  }

  clear(): void {
    this.timers.clear();
  }
}
