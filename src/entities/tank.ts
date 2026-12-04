import * as THREE from 'three';
import {
  GUNNERY,
  ENEMIES,
  PLAYER_STATS,
  SHELL_SPEED,
  TANK_RADIUS,
  type EnemyDef,
  type EnemyType,
  type TankStats,
} from '../config';
import { approach, approachAngle, clamp, forwardX, forwardZ, lerp, lerpAngle } from '../core/math';
import { makeTankMesh, type TankMesh } from '../world/meshes';
import { TankModules } from '../systems/modules';
import { stepKinematics, type DriveInput } from './kinematics';
import type { Terrain } from '../world/terrain';

export interface ShellSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

let nextId = 1;

export class Tank {
  readonly id = nextId++;
  readonly stats: TankStats;
  readonly def: EnemyDef | null;
  readonly mesh: TankMesh;
  readonly radius: number;

  x = 0;
  z = 0;
  /** Ground height under the hull (0 on flat maps); set from the terrain by the game loop. */
  y = 0;
  prevY = 0;
  /** Hull tilt from the terrain (rad): pitch is nose-up positive, roll is positive when the +x side is higher. */
  pitch = 0;
  roll = 0;
  prevPitch = 0;
  prevRoll = 0;
  /** Speed multiplier from the slope under the hull (uphill < 1, downhill > 1). */
  slopeMult = 1;
  private grounded = false;
  yaw = 0;
  speed = 0;
  vx = 0;
  vz = 0;
  /** World-space turret yaw and gun pitch. */
  turretYaw = 0;
  gunPitch = 0;
  /** Where the turret is trying to point. */
  aimYaw = 0;
  aimPitch = 0;
  hp: number;
  reload = 0;
  alive = true;
  bonus = false;
  hitFlash = 0;
  /** Distance travelled, for tread marks. */
  odometer = 0;
  /** Damageable subsystems (tracks, turret ring, engine, ammo rack). */
  readonly modules = new TankModules();
  /** Seconds left immobilised after losing a track (enemies repair automatically). */
  detracked = 0;
  /** Seconds left burning. */
  burning = 0;
  /** Seconds left with a shaken crew (cupola hit). */
  crewShock = 0;
  /** Hull yaw rate (rad/s) last step, for gun dispersion. */
  turnRate = 0;
  /** Signed distance travelled, for track animation. */
  private travel = 0;

  private prevX = 0;
  private prevZ = 0;
  private prevYaw = 0;
  private prevTurret = 0;

  constructor(
    readonly isPlayer: boolean,
    readonly enemyType: EnemyType | null = null,
  ) {
    this.def = enemyType ? ENEMIES[enemyType] : null;
    this.stats = this.def ?? PLAYER_STATS;
    const scale = this.def?.scale ?? 1;
    this.radius = TANK_RADIUS * scale;
    this.mesh = makeTankMesh(enemyType ?? 'player', this.def?.color ?? 0x5b6b2f, scale);
    this.hp = this.stats.hp;
  }

  place(x: number, z: number, yaw: number): void {
    this.x = this.prevX = x;
    this.z = this.prevZ = z;
    this.yaw = this.prevYaw = yaw;
    this.y = this.prevY = 0;
    this.pitch = this.roll = this.prevPitch = this.prevRoll = 0;
    this.slopeMult = 1;
    this.grounded = false;
    this.turretYaw = this.aimYaw = this.prevTurret = yaw;
    this.gunPitch = this.aimPitch = 0;
    this.speed = 0;
  }

  savePrev(): void {
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevY = this.y;
    this.prevPitch = this.pitch;
    this.prevRoll = this.roll;
    this.prevYaw = this.yaw;
    this.prevTurret = this.turretYaw;
  }

  drive(input: DriveInput, dt: number): void {
    const m = this.slopeMult;
    const driven =
      m === 1
        ? input
        : { ...input, maxSpeed: (input.maxSpeed ?? this.stats.maxSpeed) * m, accelMult: (input.accelMult ?? 1) * m };
    const next = stepKinematics(this, driven, this.stats, dt);
    this.turnRate = dt > 0 ? Math.abs(next.yaw - this.yaw) / dt : 0;
    this.odometer += Math.abs(next.speed * dt);
    this.travel += next.speed * dt + Math.abs(next.yaw - this.yaw) * 1.5;
    this.x = next.x;
    this.z = next.z;
    this.yaw = next.yaw;
    this.speed = next.speed;
  }

  /** Called after collision resolution to derive the actual velocity. */
  commitVelocity(dt: number): void {
    this.vx = (this.x - this.prevX) / dt;
    this.vz = (this.z - this.prevZ) / dt;
    if (dt > 0 && Math.hypot(this.vx, this.vz) < Math.abs(this.speed) * 0.5) this.speed *= 0.6;
  }

  updateTurret(dt: number, rateMult = 1): void {
    this.turretYaw = approachAngle(this.turretYaw, this.aimYaw, this.stats.turretRate * rateMult * dt);
    this.aimPitch = clamp(this.aimPitch, GUNNERY.minElevation, GUNNERY.maxElevation);
    this.gunPitch = approach(this.gunPitch, this.aimPitch, 0.8 * dt);
    this.reload = Math.max(0, this.reload - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
  }

  /** Muzzle position and shell velocity; resets the reload timer. */
  /** @param yawErr / pitchErr dispersion offsets applied to this shot only */
  fire(reloadMult = 1, yawErr = 0, pitchErr = 0): ShellSpawn {
    this.reload = this.stats.reload * reloadMult;
    const pitch = this.gunPitch + pitchErr;
    const yaw = this.turretYaw + yawErr;
    const cp = Math.cos(pitch);
    const dx = forwardX(yaw) * cp;
    const dz = forwardZ(yaw) * cp;
    const dy = Math.sin(pitch);
    const L = this.mesh.barrelLength;
    return {
      x: this.x + dx * L,
      y: this.muzzleY() + dy * L,
      z: this.z + dz * L,
      vx: dx * SHELL_SPEED,
      vy: dy * SHELL_SPEED,
      vz: dz * SHELL_SPEED,
    };
  }

  /** Coaxial machine-gun muzzle and bullet velocity with random spread; does not touch the reload. */
  machineGun(speed: number, spread: number): ShellSpawn {
    const yaw = this.turretYaw + (Math.random() - 0.5) * 2 * spread;
    const pitch = this.gunPitch + (Math.random() - 0.5) * 2 * spread;
    const cp = Math.cos(pitch);
    const dx = forwardX(yaw) * cp;
    const dz = forwardZ(yaw) * cp;
    const dy = Math.sin(pitch);
    // Offset to the right of the main gun.
    const rx = Math.cos(this.turretYaw) * 0.4;
    const rz = -Math.sin(this.turretYaw) * 0.4;
    const L = this.mesh.barrelLength * 0.45;
    return {
      x: this.x + forwardX(this.turretYaw) * L + rx,
      y: this.muzzleY() + dy * L,
      z: this.z + forwardZ(this.turretYaw) * L + rz,
      vx: dx * speed,
      vy: dy * speed,
      vz: dz * speed,
    };
  }

  /**
   * Rests the hull on the terrain: height and tilt from four track contact points, smoothed so crests do not
   * pop, plus the slope speed multiplier. The first call snaps instantly (spawn).
   */
  groundUpdate(terrain: Terrain, dt: number): void {
    const f = this.radius * 0.9;
    const s = this.radius * 0.6;
    const fx = forwardX(this.yaw);
    const fz = forwardZ(this.yaw);
    // Local +x axis in world space (the hull's right-hand side, since forward is local -z).
    const lx = Math.cos(this.yaw);
    const lz = -Math.sin(this.yaw);
    const front = terrain.groundY(this.x + fx * f, this.z + fz * f);
    const rear = terrain.groundY(this.x - fx * f, this.z - fz * f);
    const plusX = terrain.groundY(this.x + lx * s, this.z + lz * s);
    const minusX = terrain.groundY(this.x - lx * s, this.z - lz * s);
    const targetY = (front + rear + plusX + minusX) / 4;
    const targetPitch = Math.atan2(front - rear, 2 * f);
    const targetRoll = Math.atan2(plusX - minusX, 2 * s);
    if (!this.grounded) {
      this.grounded = true;
      this.y = this.prevY = targetY;
      this.pitch = this.prevPitch = targetPitch;
      this.roll = this.prevRoll = targetRoll;
    } else {
      const k = 1 - Math.exp(-10 * dt);
      this.y += (targetY - this.y) * Math.min(1, k * 1.6);
      this.pitch += (targetPitch - this.pitch) * k;
      this.roll += (targetRoll - this.roll) * k;
    }
    // Slope along the direction of travel: uphill saps speed, downhill helps a little.
    const slope = (front - rear) / (2 * f);
    this.slopeMult = slope > 0 ? 1 - Math.min(slope / 0.6, 1) * 0.55 : 1 + Math.min(-slope / 0.6, 1) * 0.15;
  }

  /** World-space height of the gun pivot: ground under the hull plus the mesh's gun height. */
  muzzleY(): number {
    return this.y + this.mesh.gunHeight;
  }

  get canFire(): boolean {
    return this.alive && this.reload <= 0;
  }

  /** Interpolated transform for rendering. */
  sync(alpha: number): void {
    const root = this.mesh.root;
    root.position.set(lerp(this.prevX, this.x, alpha), lerp(this.prevY, this.y, alpha), lerp(this.prevZ, this.z, alpha));
    const yaw = lerpAngle(this.prevYaw, this.yaw, alpha);
    root.rotation.y = yaw;
    // Slight suspension pitch under acceleration.
    // Hull tilt follows the ground; rotation order YXZ applies yaw first, then pitch, then roll.
    root.rotation.order = 'YXZ';
    root.rotation.x = clamp(this.speed * 0.004, -0.04, 0.04) + lerp(this.prevPitch, this.pitch, alpha);
    root.rotation.z = lerp(this.prevRoll, this.roll, alpha);
    this.mesh.turret.rotation.y = lerpAngle(this.prevTurret, this.turretYaw, alpha) - yaw;
    this.mesh.gun.rotation.x = this.gunPitch;
    this.mesh.trackTex.offset.x = -this.travel * 0.3;
    if (this.hitFlash > 0) this.mesh.paint.color.setRGB(1, 0.85, 0.7);
    else if (this.alive) this.mesh.paint.color.copy(this.mesh.baseColor);
  }

  interpolatedPosition(alpha: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(lerp(this.prevX, this.x, alpha), lerp(this.prevY, this.y, alpha), lerp(this.prevZ, this.z, alpha));
  }

  interpolatedTurret(alpha: number): number {
    return lerpAngle(this.prevTurret, this.turretYaw, alpha);
  }

  private shadows = true;

  /** Distant tanks skip the shadow pass and contact shadow (they are small on screen and fogged). */
  setShadows(on: boolean): void {
    if (on === this.shadows) return;
    this.shadows = on;
    this.mesh.blob.visible = on;
    this.mesh.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = on;
    });
  }

  setWrecked(): void {
    this.alive = false;
    this.mesh.paint.color.set(0x1f1c1a);
    this.mesh.bonusMarker.visible = false;
    this.mesh.shield.visible = false;
    this.mesh.turret.rotation.z = 0.15;
    this.mesh.gun.rotation.x = -0.1;
  }

  dispose(): void {
    this.mesh.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.mesh.paint.dispose();
    this.mesh.trackTex.dispose();
  }
}
