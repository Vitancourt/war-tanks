import { STEALTH } from '../config';
import { clamp, lerp, wrapAngle, yawTo } from '../core/math';
import type { Rng } from '../core/rng';
import type { DriveInput } from '../entities/kinematics';
import type { Tank } from '../entities/tank';
import { Detection, engineHeard, inViewCone, visibility } from '../systems/stealth';
import type { World } from '../world/world';
import { ballisticPitch, leadTarget } from './aim';
import { decide, type AiState } from './brain';
import { findPath } from './pathfinding';
import type { Squad } from './squad';

/** Per-tick facts about the player shared by every controller. */
export interface PlayerExposure {
  speedRatio: number;
  inFoliage: boolean;
  /** Fired within the last couple of seconds. */
  firing: boolean;
}

export interface AiContext {
  world: World;
  player: Tank;
  enemies: readonly Tank[];
  rng: Rng;
  /** 0 … 1 */
  difficulty: number;
  night: boolean;
  time: number;
  exposure: PlayerExposure;
}

export interface AiOutput extends DriveInput {
  fire: boolean;
}

const WAYPOINT_RADIUS = 2.2;
const PERCEPTION_INTERVAL = 0.2;

/** Per-tank AI: perception → state machine → path following, aiming and firing. */
export class EnemyController {
  state: AiState = 'patrol';
  readonly detection = new Detection();
  /** Detected the player and currently has line of sight. */
  spotted = false;
  private timeInState = 0;
  private path: number[] = [];
  private pathIdx = 0;
  private navVersion = -1;
  private goalTile = -1;
  private replanIn = 0;
  private perceiveIn = 0;
  private lostFor = 99;
  private hasRetreated = false;
  private dest = -1;
  private reaction = 0;
  private aimErrYaw = 0;
  private aimErrPitch = 0;
  private stuckFor = 0;
  private unstickFor = 0;
  private unstickSteer = 1;
  private sweep = 0;
  /** Shots fired since this tank (re)acquired the player: the first ones are ranging shots. */
  private shotsOnTarget = 0;

  constructor(
    readonly tank: Tank,
    readonly squad: Squad,
    private readonly ctx: AiContext,
  ) {
    this.replanIn = ctx.rng.range(0, 0.3);
    this.perceiveIn = ctx.rng.range(0, PERCEPTION_INTERVAL);
    this.sweep = ctx.rng.range(0, 6);
    this.rollAimError();
  }

  private get def() {
    return this.tank.def!;
  }

  /** Ranging shots and fast-moving targets are harder to hit. */
  private rollAimError(): void {
    const ranging = this.shotsOnTarget < 2 ? 2.2 : 1;
    const motion = 1 + this.ctx.exposure.speedRatio * 1.2;
    const shaken = this.tank.crewShock > 0 ? 2 : 1;
    const e = this.def.aimError * lerp(1.6, 0.6, this.ctx.difficulty) * ranging * motion * shaken;
    this.aimErrYaw = this.ctx.rng.range(-e, e);
    this.aimErrPitch = this.ctx.rng.range(-e, e) * 0.4;
  }

  /** Sees or hears the player; reports contacts to the squad. */
  private perceive(dt: number, dist: number): void {
    const { world, player, exposure, time } = this.ctx;
    const t = this.tank;
    if (!player.alive) {
      this.spotted = false;
      this.detection.update(dt, false, 0);
      return;
    }
    const alert = this.squad.alert !== 'calm';
    const facing =
      alert || inViewCone(t.turretYaw, yawTo(player.x - t.x, player.z - t.z), STEALTH.calmViewHalfAngle);
    const los = dist < STEALTH.viewRange && facing && world.lineOfSight(t.x, t.z, player.x, player.z);
    const vis = los
      ? visibility({ distance: dist, ...exposure, night: this.ctx.night }) *
        this.def.sight *
        lerp(0.8, 1.25, this.ctx.difficulty) *
        (alert ? 1.4 : 1)
      : 0;
    const was = this.spotted;
    this.detection.update(dt, los, vis);
    this.spotted = los && this.detection.spotted;
    if (this.spotted) {
      this.squad.report(player, time);
      if (!was) {
        this.reaction = lerp(1.4, 0.5, this.ctx.difficulty);
        this.shotsOnTarget = 0;
        this.rollAimError();
      }
    } else if (!alert && engineHeard(dist, exposure.speedRatio)) {
      // Heard an engine nearby: investigate roughly where it came from.
      const r = this.ctx.rng;
      this.squad.hear({ x: player.x + r.range(-8, 8), z: player.z + r.range(-8, 8) }, time, 8);
    }
  }

  update(dt: number): AiOutput {
    const { world, player } = this.ctx;
    const t = this.tank;
    const out: AiOutput = { throttle: 0, steer: 0, fire: false };
    const distPlayer = player.alive ? Math.hypot(player.x - t.x, player.z - t.z) : Infinity;

    this.perceiveIn -= dt;
    if (this.perceiveIn <= 0) {
      this.perceiveIn = PERCEPTION_INTERVAL;
      this.perceive(PERCEPTION_INTERVAL, distPlayer);
    }
    this.lostFor = this.spotted ? 0 : this.lostFor + dt;
    this.reaction = Math.max(0, this.reaction - dt);

    // --- State machine ---
    this.timeInState += dt;
    const arrived = this.dest >= 0 && world.tileAt(t.x, t.z) === this.dest;
    const next = decide(this.state, this.def, {
      spotted: this.spotted,
      squadAlert: this.squad.alert,
      distToPlayer: distPlayer,
      lostFor: this.lostFor,
      hpRatio: t.hp / t.stats.hp,
      timeInState: this.timeInState,
      hasRetreated: this.hasRetreated,
      arrived,
      regrouping: this.squad.regroupFor > 0,
    });
    if (next !== this.state) this.enter(next);

    // --- Movement goal ---
    let goal = -1;
    let hold = false;
    let backOff = false;
    let maxThrottle = 1;
    const slot = this.squad.slot(t);
    switch (this.state) {
      case 'patrol': {
        const wp = this.squad.patrolTarget();
        goal = world.openTileNear(wp.x + slot.x, wp.z + slot.z, 2);
        maxThrottle = 0.5;
        break;
      }
      case 'search': {
        // Advance cautiously toward the (approximate) last known position, staying on the leash.
        const lk = this.squad.lastKnown ?? this.squad.home;
        const p = this.squad.anchor({ x: lk.x + slot.x, z: lk.z + slot.z });
        goal = world.openTileNear(p.x, p.z, 3);
        maxThrottle = 0.55;
        break;
      }
      case 'engage': {
        // Garrisons fight from the edge of their post instead of chasing across the map.
        const p = this.squad.anchor({ x: player.x, z: player.z });
        goal = world.tileAt(p.x, p.z);
        if (goal < 0 || p.x !== player.x || p.z !== player.z) goal = world.openTileNear(p.x, p.z, 2);
        switch (t.enemyType) {
          case 'brawler':
            hold = distPlayer < 22;
            break;
          case 'hunter':
            hold = distPlayer >= 32;
            backOff = distPlayer < 28;
            break;
          case 'scout':
            hold = distPlayer < 30;
            backOff = distPlayer < 16;
            break;
          case 'heavy':
            hold = distPlayer < 14;
            maxThrottle = 0.8;
            break;
        }
        break;
      }
      case 'flank':
      case 'retreat':
        goal = this.dest;
        break;
    }

    // --- Path planning (nav changes are picked up within the staggered replan window) ---
    this.replanIn -= dt;
    if (world.navVersion !== this.navVersion && this.replanIn > 0.6)
      this.replanIn = this.ctx.rng.range(0.05, 0.6);
    if (goal !== this.goalTile || this.replanIn <= 0) this.plan(goal);

    // --- Path following ---
    let breach = -1;
    if (!hold && this.pathIdx < this.path.length) {
      let wp = this.path[this.pathIdx];
      let c = world.tileCenter(wp);
      if (Math.hypot(c.x - t.x, c.z - t.z) < WAYPOINT_RADIUS && this.pathIdx < this.path.length - 1) {
        this.pathIdx++;
        wp = this.path[this.pathIdx];
        c = world.tileCenter(wp);
      }
      if (world.isBreachable(wp)) breach = wp;
      const atGoal =
        this.pathIdx === this.path.length - 1 && Math.hypot(c.x - t.x, c.z - t.z) < WAYPOINT_RADIUS;
      if (breach >= 0) this.faceTo(c.x, c.z, out);
      else if (!atGoal) this.steerTo(c.x, c.z, out);
    }
    if (backOff && player.alive) {
      // Reverse away while keeping the front armour toward the player.
      this.faceTo(player.x, player.z, out);
      out.throttle = -1;
    }
    out.throttle = clamp(out.throttle, -1, maxThrottle);
    this.separate(out);
    this.unstick(dt, out);

    // --- Aim & fire ---
    if (this.spotted) {
      const lead = leadTarget(t.x, t.z, player.x, player.z, player.vx, player.vz);
      this.aimAt(lead.x, lead.z, 1.2);
      const aligned = Math.abs(wrapAngle(t.turretYaw - t.aimYaw)) < 0.04;
      if (t.canFire && aligned && this.reaction <= 0) {
        out.fire = true;
        this.shotsOnTarget++;
        this.rollAimError();
      }
    } else if (breach >= 0) {
      const c = world.tileCenter(breach);
      this.aimAt(c.x, c.z, 1.5);
      if (t.canFire && Math.abs(wrapAngle(t.turretYaw - t.aimYaw)) < 0.05) out.fire = true;
    } else if (this.squad.lastKnown && this.state !== 'patrol') {
      // Turret watches the last known position, sweeping a little.
      const lk = this.squad.lastKnown;
      this.sweep += dt;
      t.aimYaw = wrapAngle(yawTo(lk.x - t.x, lk.z - t.z) + Math.sin(this.sweep * 0.9) * 0.5);
      t.aimPitch = 0;
    } else {
      // Patrol scan: look around the hull heading.
      this.sweep += dt;
      t.aimYaw = wrapAngle(t.yaw + Math.sin(this.sweep * 0.5) * 1.1);
      t.aimPitch = 0;
    }
    return out;
  }

  private aimAt(x: number, z: number, y: number): void {
    const t = this.tank;
    const d = Math.hypot(x - t.x, z - t.z);
    t.aimYaw = wrapAngle(yawTo(x - t.x, z - t.z) + this.aimErrYaw);
    t.aimPitch = ballisticPitch(d, y - t.mesh.gunHeight) + this.aimErrPitch;
  }

  private enter(state: AiState): void {
    const { world, player, rng } = this.ctx;
    this.state = state;
    this.timeInState = 0;
    this.dest = -1;
    const t = this.tank;
    if (state === 'retreat') {
      this.hasRetreated = true;
      const home = this.squad.home;
      this.dest = world.openTileNear(home.x + rng.range(-6, 6), home.z + rng.range(-6, 6), 4);
    } else if (state === 'flank' && player.alive) {
      const away = Math.atan2(t.x - player.x, t.z - player.z);
      const angle = away + (rng.chance(0.5) ? 1 : -1) * (Math.PI / 2);
      const p = this.squad.anchor({ x: player.x + Math.sin(angle) * 18, z: player.z + Math.cos(angle) * 18 });
      this.dest = world.openTileNear(p.x, p.z, 3);
    }
    if ((state === 'flank' || state === 'retreat') && this.dest < 0) this.state = 'search';
  }

  private plan(goal: number): void {
    const w = this.ctx.world;
    this.goalTile = goal;
    this.navVersion = w.navVersion;
    this.replanIn = 2.5 + this.ctx.rng.range(0, 1);
    const start = w.tileAt(this.tank.x, this.tank.z);
    if (start < 0 || goal < 0) {
      this.path = [];
      return;
    }
    const breach = this.def.breachCost;
    this.path = findPath(w.cols, w.rows, (t) => w.navCost(t, breach), start, goal) ?? [];
    this.pathIdx = 0;
  }

  private faceTo(x: number, z: number, out: AiOutput): number {
    const diff = wrapAngle(yawTo(x - this.tank.x, z - this.tank.z) - this.tank.yaw);
    out.steer = clamp(diff * 2.5, -1, 1);
    return diff;
  }

  private steerTo(x: number, z: number, out: AiOutput): void {
    const diff = this.faceTo(x, z, out);
    const a = Math.abs(diff);
    out.throttle = a < 0.6 ? 1 : a < 1.2 ? 0.4 : 0;
  }

  /** Small steering bias away from nearby allies so they don't stack in alleys. */
  private separate(out: AiOutput): void {
    const t = this.tank;
    let sx = 0;
    let sz = 0;
    for (const o of this.ctx.enemies) {
      if (o === t || !o.alive) continue;
      const dx = t.x - o.x;
      const dz = t.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01 && d < 7) {
        sx += (dx / d) * (7 - d);
        sz += (dz / d) * (7 - d);
        // Let the tank in front go first.
        const ahead = (o.x - t.x) * -Math.sin(t.yaw) + (o.z - t.z) * -Math.cos(t.yaw);
        if (ahead > 0 && d < 5) out.throttle = Math.min(out.throttle, 0.3);
      }
    }
    if (sx || sz) {
      const diff = wrapAngle(yawTo(sx, sz) - t.yaw);
      out.steer = clamp(out.steer + clamp(diff, -1, 1) * 0.3, -1, 1);
    }
  }

  private unstick(dt: number, out: AiOutput): void {
    const t = this.tank;
    if (this.unstickFor > 0) {
      this.unstickFor -= dt;
      out.throttle = -0.8;
      out.steer = this.unstickSteer;
      return;
    }
    if (out.throttle > 0.3 && Math.hypot(t.vx, t.vz) < 0.6) this.stuckFor += dt;
    else this.stuckFor = Math.max(0, this.stuckFor - dt);
    if (this.stuckFor > 1.4) {
      this.stuckFor = 0;
      this.unstickFor = 0.9;
      this.unstickSteer = this.ctx.rng.chance(0.5) ? 1 : -1;
      this.replanIn = 0.9;
    }
  }
}
