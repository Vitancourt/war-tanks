import { STEALTH } from '../config';
import type { Tank } from '../entities/tank';

export type SquadAlert = 'calm' | 'searching' | 'engaged';
/** Garrisons guard a post; patrols roam and respond to reports; reinforcements hunt. */
export type SquadRole = 'garrison' | 'patrol' | 'reinforcement';

export interface Point {
  x: number;
  z: number;
}

let nextSquadId = 1;

/** A group of enemy tanks that shares contact information and acts together. */
export class Squad {
  readonly id = nextSquadId++;
  alert: SquadAlert = 'calm';
  lastKnown: Point | null = null;
  /** How uncertain `lastKnown` is (metres): 0 for a sighting, larger for sounds and radio. */
  uncertainty = 0;
  lastSeenAt = -Infinity;
  private alertedAt = -Infinity;
  private patrolIdx = 0;
  /** Seconds left of a regroup (fall back to home after heavy losses). */
  regroupFor = 0;
  private regrouped = false;
  readonly initialSize: number;

  constructor(
    readonly members: Tank[],
    readonly home: Point,
    readonly patrol: Point[],
    readonly role: SquadRole = 'garrison',
  ) {
    this.initialSize = members.length;
  }

  /** Garrisons stay within a leash of their post (shorter when only searching); other squads go anywhere. */
  get leash(): number {
    if (this.role !== 'garrison') return Infinity;
    return this.alert === 'engaged' ? STEALTH.garrisonLeash : STEALTH.garrisonSearchLeash;
  }

  /** Clamps a destination to the squad's leash around home. */
  anchor(p: Point): Point {
    const dx = p.x - this.home.x;
    const dz = p.z - this.home.z;
    const d = Math.hypot(dx, dz);
    if (d <= this.leash) return p;
    return { x: this.home.x + (dx / d) * this.leash, z: this.home.z + (dz / d) * this.leash };
  }

  get alive(): Tank[] {
    return this.members.filter((t) => t.alive);
  }

  get leader(): Tank | null {
    return this.alive[0] ?? null;
  }

  get wiped(): boolean {
    return this.alive.length === 0;
  }

  /** A member has eyes on the player. */
  report(p: Point, time: number): void {
    this.lastKnown = { x: p.x, z: p.z };
    this.uncertainty = 0;
    this.lastSeenAt = time;
    if (this.alert !== 'engaged') this.alertedAt = time;
    this.alert = 'engaged';
  }

  /**
   * Second-hand information (noise, radio): investigate an approximate position if not already in
   * contact. `uncertainty` is the radius the squad will spread its search over.
   */
  hear(p: Point, time: number, uncertainty = 10): void {
    if (this.alert === 'engaged' && time - this.lastSeenAt < STEALTH.memory) return;
    this.lastKnown = { x: p.x, z: p.z };
    this.uncertainty = uncertainty;
    if (this.alert === 'calm') this.alertedAt = time;
    this.alert = 'searching';
  }

  /** True while the squad has a recent visual fix on the player. */
  inContact(time: number, freshness = STEALTH.memory): boolean {
    return this.alert === 'engaged' && time - this.lastSeenAt <= freshness;
  }

  update(dt: number, time: number): void {
    if (this.alert === 'engaged' && time - this.lastSeenAt > STEALTH.memory) this.alert = 'searching';
    if (this.alert === 'searching' && time - Math.max(this.lastSeenAt, this.alertedAt) > STEALTH.searchTime) {
      this.alert = 'calm';
      this.lastKnown = null;
    }
    this.regroupFor = Math.max(0, this.regroupFor - dt);
    if (
      !this.regrouped &&
      this.alive.length > 0 &&
      this.alive.length <= this.initialSize / 2 &&
      this.initialSize > 1
    ) {
      this.regrouped = true;
      this.regroupFor = 8;
    }
  }

  /** Current patrol waypoint; advances when the leader gets close. */
  patrolTarget(): Point {
    if (this.patrol.length === 0) return this.home;
    const wp = this.patrol[this.patrolIdx % this.patrol.length];
    const l = this.leader;
    if (l && Math.hypot(l.x - wp.x, l.z - wp.z) < 4) this.patrolIdx++;
    return this.patrol[this.patrolIdx % this.patrol.length];
  }

  /** Spread offsets so members don't all drive to the same point; wider when the fix is vague. */
  slot(t: Tank): Point {
    const i = this.alive.indexOf(t);
    const spread = 7 + this.uncertainty * 0.6;
    if (i <= 0) return { x: 0, z: 0 };
    const a = (i * 2 * Math.PI) / 3 + 0.6;
    return { x: Math.cos(a) * spread, z: Math.sin(a) * spread };
  }
}
