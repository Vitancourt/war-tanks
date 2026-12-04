import * as THREE from 'three';
import {
  AIRSTRIKE_DAMAGE,
  AMMO,
  AMMO_CACHE,
  AP_DAMAGE_MULT,
  ARTILLERY,
  BONUS_CARRIER_CHANCE,
  BOOST,
  CAR_EXPLOSION,
  DEPOT_BLAST,
  GUNNERY,
  MG_SHELL,
  MODULES,
  PLAYER_SHELL,
  AP_PEN_MULT,
  INSERTION_SHIELD,
  MACHINE_GUN,
  MG_ROUNDS_PER_TARGET_HIT,
  OBJECTIVES,
  PLAYER_STATS,
  POWERUPS,
  POWERUP_LIFETIME,
  REPAIR_AMOUNT,
  SHELL_GRAVITY,
  SHELL_SPEED,
  STEALTH,
  SUPPLY,
  TILE,
  TORPEDO,
  type ModuleName,
  type ObjectiveKind,
  type PowerUpKind,
} from './config';
import { EventBus } from './core/events';
import type { Input } from './core/input';
import { clamp, forwardX, forwardZ, wrapAngle, yawTo } from './core/math';
import { Rng } from './core/rng';
import type { Settings } from './core/storage';
import { EnemyController, type AiContext } from './ai/controller';
import { Squad, type Point, type SquadRole } from './ai/squad';
import type { Sound } from './audio/sound';
import { Tank } from './entities/tank';
import { Ammo } from './systems/ammo';
import { Battery } from './systems/artillery';
import { CameraRig } from './systems/cameraRig';
import { splashDamage } from './systems/damage';
import {
  intersectTank,
  previewShot,
  resolveShot,
  ZONE_LABEL,
  type ArmorHit,
  type Crit,
  type PenVerdict,
} from './systems/armor';
import { ballisticPitch } from './ai/aim';
import { scorchMarks, treadMarks } from './systems/decals';
import { FlashLights } from './systems/flashLights';
import { Mission, Reinforcements, type Objective } from './systems/mission';
import { Particles } from './systems/particles';
import { ActiveEffects } from './systems/powerups';
import { ShellPool, type Shell } from './systems/projectiles';
import type { ScoreKeeper } from './systems/scoring';
import { pickWeighted, squadComposition } from './systems/spawner';
import { Overheat } from './systems/weapons';
import type { Hud, StealthStatus } from './ui/hud';
import { Minimap, type MapBlip } from './ui/minimap';
import { CityView } from './world/cityView';
import type { CityAssets } from './world/assets';
import { OBJECTIVE_TILES, parseLevel, type LevelDef, type TileSpec } from './world/level';
import { generateTerrain } from './world/terraingen';
import { createLighting, type Lighting } from './world/lighting';
import { makeExtractionMesh, makePickupMesh, makeSupplyMesh } from './world/meshes';
import { World, type Prop } from './world/world';

export type GameState = 'playing' | 'won' | 'lost';
export type WeaponKind = 'torpedo' | 'mg';

/** Seconds to swap between weapons (no firing meanwhile). */
const WEAPON_SWITCH_TIME = 0.35;

export interface Session {
  score: ScoreKeeper;
}

export interface GameDeps {
  camera: THREE.PerspectiveCamera;
  input: Input;
  sound: Sound;
  hud: Hud;
  settings: Settings;
  shadows: boolean;
  shadowSize: number;
  particleCap: number;
  /** Drawing-buffer height in pixels (for particle sprite sizing). */
  pixelHeight: () => number;
  renderer: THREE.WebGLRenderer;
  /** CC0 city models, or null for the procedural fallback. */
  assets: CityAssets | null;
}

interface Pickup {
  kind: PowerUpKind;
  x: number;
  z: number;
  age: number;
  mesh: THREE.Group;
}

interface Supply {
  x: number;
  z: number;
  mesh: THREE.Group;
}

interface Wreck {
  tank: Tank;
  t: number;
}

interface PendingStrike {
  x: number;
  z: number;
  t: number;
  marker: THREE.Mesh;
}

interface RadioRelay {
  at: number;
  pos: Point;
  from: Squad;
}

export interface GameResult {
  won: boolean;
  reason: string;
  seconds: number;
}

const END_DELAY = 2.8;
const tmpV = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const MODULE_LABEL: Record<ModuleName, string> = {
  tracks: 'Tracks damaged — speed reduced',
  turret: 'Turret ring hit — slow traverse',
  engine: 'Engine hit — no boost',
  ammo: 'Ammo rack damaged — slower reload',
};

/** One mission: owns the scene, simulation and mission state. */
export class Game {
  readonly scene = new THREE.Scene();
  readonly world: World;
  readonly events = new EventBus();
  state: GameState = 'playing';
  readonly def: LevelDef;
  readonly rig: CameraRig;

  private city: CityView;
  private lighting: Lighting;
  private particles: Particles;
  private treads = treadMarks();
  private scorches = scorchMarks();
  /** Shell craters from earlier fighting (separate so combat scorches never overwrite them). */
  private craters = scorchMarks(80);
  /** Points that emit rising smoke columns (fires burning in and around the city). */
  private smokeSources: Point[] = [];
  private ambientTimer = 0;
  private exhaustTimer = 0;
  private flashes: FlashLights;
  private shells = new ShellPool();
  private minimap: Minimap;
  private rng: Rng;
  private ai: AiContext;

  readonly player: Tank;
  private enemies: EnemyController[] = [];
  private squads: Squad[] = [];
  private wrecks: Wreck[] = [];
  private pickups: Pickup[] = [];
  private supplies: Supply[] = [];
  readonly effects = new ActiveEffects();
  readonly mg = new Overheat();
  weapon: WeaponKind = 'torpedo';
  private switchTime = 0;
  readonly ammo: Ammo;
  /** The player's damageable modules. */
  get modules() {
    return this.player.modules;
  }
  readonly mission: Mission;
  private reinforcements: Reinforcements;
  private batteries = new Map<number, Battery>();
  private strikes: PendingStrike[] = [];
  private relays: RadioRelay[] = [];
  private lastDispatchAt = -Infinity;
  private extraction: ReturnType<typeof makeExtractionMesh>;
  private headlight: THREE.SpotLight | null = null;

  time = 0;
  kills = 0;
  /** Times a squad went from unaware to engaged (stealth bonus). */
  timesSpotted = 0;
  private endTimer = 0;
  private endReason = '';
  private ended = false;
  private insertionShield = INSERTION_SHIELD;
  private boostTime = 0;
  private boostCooldown = 0;
  /** Camera orbit yaw / pitch (mouse). The gun aims at whatever is under the crosshair. */
  private aimYaw = 0;
  private aimPitch = 0;
  /** World point under the crosshair (from the camera raycast), or null before the first frame. */
  private aimPoint: THREE.Vector3 | null = null;
  /** Current gun dispersion (radians): blooms when moving/turning/firing, shrinks while aiming. */
  dispersion: number = GUNNERY.base * 4;
  private lastTurretYaw = 0;
  /** Penetration preview at the crosshair when it is on an enemy tank. */
  private aimVerdict: PenVerdict | null = null;
  private lastFireAt = -99;
  private lastMgNoiseAt = -99;
  private emptyClickAt = -99;
  private warnCooldown = 0;
  private smokeTimer = 0;
  private visibleEnemies = new Set<Tank>();
  private visTimer = 0;
  private carIgnitedByPlayer = new Set<number>();
  /** Machine-gun rounds that have hit each target, so sustained fire can still wreck it. */
  private mgHitsOnTarget = new Map<number, number>();
  private exploded: Prop[] = [];
  private wasEngaged = new Map<Squad, boolean>();
  private stealth: StealthStatus = 'hidden';

  onEnd: (result: GameResult) => void = () => undefined;

  constructor(
    readonly levelIndex: number,
    def: LevelDef,
    readonly session: Session,
    private readonly deps: GameDeps,
    readonly demo = false,
  ) {
    this.def = def;
    const level = parseLevel(def);
    this.rng = new Rng(def.seed);
    // Heightmap maps carry terrain generation params; legacy maps stay flat.
    this.world = new World(
      level,
      new Rng(def.seed),
      def.terrain
        ? generateTerrain({ cols: level.cols, rows: level.rows, tile: TILE, seed: def.terrain.seed }).terrain
        : undefined,
    );
    this.lighting = createLighting(this.scene, def.timeOfDay, deps.shadows, deps.shadowSize, deps.renderer);
    this.city = new CityView(
      this.world,
      def.district,
      this.lighting.preset.windowGlow,
      this.lighting.preset.streetLights,
      deps.assets,
    );
    this.particles = new Particles(deps.particleCap);
    this.scene.add(
      this.city.group,
      this.particles.group,
      this.treads.mesh,
      this.scorches.mesh,
      this.craters.mesh,
      this.shells.group,
    );
    this.flashes = new FlashLights(this.scene);

    // Mission: targets and extraction.
    const objectives: Objective[] = level.objectives.map((o) => {
      const tile = this.world.tileOf(o);
      return { tile, kind: OBJECTIVE_TILES[o.ch], ...this.world.tileCenter(tile), destroyed: false };
    });
    const ex = this.center(level.extraction);
    this.mission = new Mission(objectives, ex);
    for (const o of objectives)
      if (o.kind === 'artillery') this.batteries.set(o.tile, new Battery(o.x, o.z, this.rng));
    this.reinforcements = new Reinforcements(def.reinforcements, [18, 28], this.rng);
    this.extraction = makeExtractionMesh();
    this.extraction.root.position.set(ex.x, 0, ex.z);
    this.extraction.setActive(false, 0);
    this.scene.add(this.extraction.root);

    const ammo = def.ammo ?? AMMO;
    this.ammo = new Ammo(ammo.torpedoes, ammo.bullets);

    const spawn = this.center(level.playerSpawn);
    this.player = new Tank(true);
    this.player.place(spawn.x, spawn.z, def.terrain ? -Math.PI / 2 : 0); // sandbox faces east, toward the bridge
    if (!demo) this.scene.add(this.player.mesh.root);
    if (this.lighting.preset.headlights) {
      const light = new THREE.SpotLight(0xfff0c8, 60, 45, 0.55, 0.5, 1.2);
      light.position.set(0, 1.6, -2.2);
      light.target.position.set(0, 0, -20);
      this.player.mesh.root.add(light, light.target);
      this.headlight = light;
    }

    this.ai = {
      world: this.world,
      player: this.player,
      enemies: [],
      rng: this.rng,
      difficulty: def.difficulty,
      night: def.timeOfDay === 'night',
      time: 0,
      exposure: { speedRatio: 0, inFoliage: false, firing: false },
    };
    // Squads posted next to a target guard it; the others patrol the district.
    for (const g of level.garrisons) {
      const at = this.center(g);
      const guarding = objectives.some((o) => Math.hypot(o.x - at.x, o.z - at.z) <= 16);
      this.spawnSquad(at, guarding ? 'garrison' : 'patrol');
    }
    for (const s of level.supplies) {
      const p = this.center(s);
      const mesh = makeSupplyMesh();
      mesh.position.set(p.x, 0, p.z);
      this.scene.add(mesh);
      this.supplies.push({ ...p, mesh });
    }

    this.battleDamage(new Rng(def.seed * 13 + 5));

    this.rig = new CameraRig(deps.camera, this.world);
    this.rig.baseFov = deps.settings.fov;
    this.minimap = new Minimap(this.world);
    this.events.on('propDestroyed', () => this.minimap.invalidate());
  }

  /**
   * The city has already seen fighting: shell craters in the streets, burnt-out cars, shelled
   * buildings, and fires sending smoke columns up inside and beyond the walls.
   */
  private battleDamage(rng: Rng): void {
    const w = this.world;
    const keep = (x: number, z: number): boolean =>
      Math.hypot(x - this.player.x, z - this.player.z) > 12 &&
      Math.hypot(x - this.mission.extraction.x, z - this.mission.extraction.z) > 8;
    for (let t = 0; t < w.cols * w.rows; t++) {
      const p = w.props[t];
      const c = w.tileCenter(t);
      if (!p && rng.chance(0.07) && keep(c.x, c.z))
        this.craters.add(
          c.x + rng.range(-1.5, 1.5),
          c.z + rng.range(-1.5, 1.5),
          rng.range(0, 6.28),
          rng.range(3, 5.5),
        );
      if (!p) continue;
      if (p.kind === 'car' && rng.chance(0.22)) {
        w.destroy(p);
        this.city.refresh(p);
        if (rng.chance(0.4)) this.smokeSources.push({ x: p.x, z: p.z });
      } else if (p.kind === 'building' && rng.chance(0.1) && keep(p.x, p.z)) {
        w.hitProp(p, Math.ceil(p.maxHits / 2), false);
        this.city.refresh(p);
        if (rng.chance(0.5)) this.smokeSources.push({ x: p.x, z: p.z });
      }
    }
    // Distant fires beyond the walls.
    for (let i = 0; i < 4; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(75, 115);
      this.smokeSources.push({ x: Math.cos(a) * r, z: Math.sin(a) * r });
    }
    w.navVersion++;
  }

  /** Ambient battlefield effects: smoke columns, drifting ash and embers near the camera, exhaust. */
  private ambience(dt: number): void {
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 0.3;
      for (const s of this.smokeSources) this.particles.emit('column', s.x, 2, s.z, 1, 2);
      const cam = this.deps.camera.position;
      const night = this.def.timeOfDay === 'night' || this.def.timeOfDay === 'dusk';
      for (let i = 0; i < 2; i++)
        this.particles.emit(
          'ash',
          cam.x + this.rng.range(-22, 22),
          this.rng.range(4, 14),
          cam.z + this.rng.range(-22, 22),
          1,
          0,
        );
      if (night && this.rng.chance(0.5))
        this.particles.emit(
          'ember',
          cam.x + this.rng.range(-18, 18),
          this.rng.range(0.5, 3),
          cam.z + this.rng.range(-18, 18),
          1,
          0,
        );
    }
    // Diesel exhaust from tanks near the camera (more when accelerating hard).
    this.exhaustTimer -= dt;
    if (this.exhaustTimer > 0) return;
    this.exhaustTimer = 0.14;
    const cam = this.deps.camera.position;
    for (const t of this.allTanks()) {
      if (Math.hypot(t.x - cam.x, t.z - cam.z) > 60) continue;
      const back = 2.3 * (t.def?.scale ?? 1);
      const moving = Math.abs(t.speed) > 0.5;
      if (!moving && Math.random() < 0.6) continue;
      this.particles.emit(
        'smoke',
        t.x - forwardX(t.yaw) * back,
        1.3,
        t.z - forwardZ(t.yaw) * back,
        1,
        0.2,
        moving ? 0.35 : 0.22,
      );
    }
  }

  private center(t: TileSpec): Point {
    return this.world.tileCenter(this.world.tileOf(t));
  }

  /**
   * Creates a squad around `at`. Garrisons walk a small loop around their post, patrols roam a wide
   * route through the enemy-held north, reinforcements head for an approximate last contact.
   */
  private spawnSquad(at: Point, role: SquadRole, lastKnown?: Point): Squad | null {
    const def = this.def;
    const size = this.rng.int(def.squadSize[0], def.squadSize[1] + 1);
    const types = squadComposition(size, def.mix, this.rng);
    const patrol: Point[] = [at];
    const w = this.world;
    const reach = role === 'garrison' ? 16 : 0;
    for (let i = 0; i < (role === 'patrol' ? 4 : 3); i++) {
      // Patrol routes stay in the enemy-held northern half, leaving the insertion area quiet.
      const x =
        role === 'patrol'
          ? this.rng.range(-w.width / 2 + 8, w.width / 2 - 8)
          : at.x + this.rng.range(-reach, reach);
      const z =
        role === 'patrol' ? this.rng.range(-w.depth / 2 + 8, 0) : at.z + this.rng.range(-reach, reach);
      const tile = w.openTileNear(x, z, 3);
      if (tile >= 0) patrol.push(w.tileCenter(tile));
    }
    const members: Tank[] = [];
    const squad = new Squad(members, at, role === 'reinforcement' ? [at] : patrol, role);
    types.forEach((type, i) => {
      const a = (i / types.length) * Math.PI * 2;
      const tile = this.world.openTileNear(
        at.x + Math.cos(a) * (i ? 6 : 0),
        at.z + Math.sin(a) * (i ? 6 : 0),
        3,
      );
      if (tile < 0) return;
      const p = this.world.tileCenter(tile);
      const tank = new Tank(false, type);
      tank.place(p.x, p.z, role === 'reinforcement' ? Math.PI : this.rng.range(-Math.PI, Math.PI));
      tank.bonus = this.rng.chance(BONUS_CARRIER_CHANCE);
      tank.mesh.bonusMarker.visible = tank.bonus;
      members.push(tank);
      if (!this.demo) this.scene.add(tank.mesh.root);
      this.enemies.push(new EnemyController(tank, squad, this.ai));
      if (role === 'reinforcement') this.particles.emit('dust', p.x, 0.5, p.z, 10, 3);
    });
    if (members.length === 0) return null;
    if (lastKnown) squad.hear(this.blur(lastKnown, 20), this.time, 20);
    this.squads.push(squad);
    return squad;
  }

  // ------------------------------------------------------------------ update

  update(dt: number): void {
    if (this.demo) {
      this.city.update(dt);
      this.particles.update(dt);
      this.flashes.update(dt);
      return;
    }
    const { input } = this.deps;
    if (this.state === 'playing') this.time += dt;

    this.player.savePrev();
    for (const c of this.enemies) c.tank.savePrev();

    const p = this.player;
    this.ai.time = this.time;
    this.ai.enemies = this.enemies.map((c) => c.tank);
    this.ai.exposure = {
      speedRatio: Math.abs(p.speed) / PLAYER_STATS.maxSpeed,
      inFoliage: this.world.nearFoliage(p.x, p.z, STEALTH.foliageRadius),
      firing: this.time - this.lastFireAt < 2,
    };

    this.updatePlayer(dt);
    for (const c of this.enemies) {
      const t = c.tank;
      const out = c.update(dt);
      const m = t.modules;
      if (t.detracked > 0) {
        out.throttle = 0;
        out.steer = 0;
      }
      t.drive(
        { ...out, maxSpeed: t.stats.maxSpeed * m.speedMult, turnMult: m.turnMult, accelMult: m.accelMult },
        dt,
      );
      if (out.fire && this.state === 'playing') this.fire(t);
    }
    this.collideTanks(dt);
    this.player.updateTurret(dt, this.modules.turretMult);
    for (const c of this.enemies) c.tank.updateTurret(dt, c.tank.modules.turretMult);
    for (const t of this.allTanks()) this.tickConditions(t, dt);

    this.shells.step(dt, (s, px, py, pz) => this.shellCollide(s, px, py, pz));
    this.projectileTrails();
    for (const car of this.world.updateFuses(dt, this.exploded)) this.explodeCar(car);
    this.burnEffects(dt);
    this.ambience(dt);

    this.updateSquads(dt);
    if (this.state === 'playing') {
      this.updateArtillery(dt);
      this.updateReinforcements(dt);
    }
    this.updateStrikes(dt);
    this.updatePickups(dt);
    this.updateSupplies();
    this.effects.update(dt);
    this.updateWrecks(dt);
    this.updateVisibility(dt);
    this.city.update(dt);
    this.particles.update(dt);
    this.flashes.update(dt);
    this.extraction.setActive(this.mission.complete, this.time);
    if (this.mission.complete && Math.random() < dt * 6) {
      const e = this.mission.extraction;
      this.particles.emit('sparkle', e.x, 0.5, e.z, 1, 6);
    }

    if (this.state === 'playing' && p.alive && this.mission.canExtract(p.x, p.z)) this.win();
    if (this.state !== 'playing') {
      this.endTimer += dt;
      if (this.endTimer > END_DELAY && !this.ended) {
        this.ended = true;
        this.onEnd({ won: this.state === 'won', reason: this.endReason, seconds: this.time });
      }
    }
    if (input.wasPressed('KeyV')) this.rig.toggle();
  }

  private updatePlayer(dt: number): void {
    const { input, settings, hud } = this.deps;
    const p = this.player;
    const { dx, dy } = input.consumeMouse();
    // Sniper zoom slows the mouse in proportion to the magnification.
    const sens = 0.0022 * settings.sensitivity * (this.zooming ? 0.33 : 1);
    this.aimYaw = wrapAngle(this.aimYaw - dx * sens);
    this.aimPitch = clamp(this.aimPitch - dy * sens * (settings.invertY ? -1 : 1), -0.5, 0.55);
    this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    this.boostTime = Math.max(0, this.boostTime - dt);
    this.insertionShield = Math.max(0, this.insertionShield - dt);
    this.warnCooldown = Math.max(0, this.warnCooldown - dt);
    p.mesh.shield.visible = p.alive && (this.insertionShield > 0 || this.effects.has('shield'));
    this.mg.update(dt, input.fire && this.weapon === 'mg' && p.alive);
    this.switchTime = Math.max(0, this.switchTime - dt);
    const wheel = input.consumeWheel();
    if (input.wasPressed('Digit1')) this.selectWeapon('torpedo');
    else if (input.wasPressed('Digit2')) this.selectWeapon('mg');
    else if (wheel !== 0) this.selectWeapon(this.weapon === 'torpedo' ? 'mg' : 'torpedo');
    if (!p.alive || this.state !== 'playing') return;

    this.aimGun(dt);
    const throttle = input.axis('KeyS', 'KeyW');
    const steer = input.axis('KeyD', 'KeyA');
    if ((input.isDown('ShiftLeft') || input.isDown('ShiftRight')) && throttle > 0) {
      if (!this.modules.canBoost) {
        if (this.warnCooldown <= 0) {
          hud.message('', 'Engine damaged — boost unavailable (hold R to repair)', 1.5);
          this.warnCooldown = 3;
        }
      } else if (this.boostCooldown <= 0 && this.boostTime <= 0) {
        this.boostTime = BOOST.duration;
        this.boostCooldown = BOOST.duration + BOOST.cooldown;
      }
    }
    if (this.boostTime > 0)
      this.particles.emit('smoke', p.x - forwardX(p.yaw) * 2.4, 1.2, p.z - forwardZ(p.yaw) * 2.4, 1, 0.3);
    const top = (this.boostTime > 0 ? BOOST.speed : PLAYER_STATS.maxSpeed) * this.modules.speedMult;
    p.drive(
      { throttle, steer, maxSpeed: top, turnMult: this.modules.turnMult, accelMult: this.modules.accelMult },
      dt,
    );

    // Field repair: hold R while stationary.
    const stationary = Math.abs(p.speed) < 0.4 && throttle === 0;
    if (p.burning > 0 && input.isDown('KeyR') && stationary) {
      p.burning = 0;
      hud.message('', 'Fire extinguished', 1.4);
    }
    if (this.modules.repair(dt, input.isDown('KeyR'), stationary)) {
      hud.message('', 'Field repairs complete', 1.6);
      this.deps.sound.pickup();
    }

    if (!input.fire || this.switchTime > 0) return;
    if (this.weapon === 'torpedo') {
      if (!p.canFire) return;
      if (this.ammo.useTorpedo()) this.fire(p);
      else this.dryFire('Out of torpedoes — press 2 for the machine gun or find a supply crate');
    } else if (this.mg.ready) {
      if (this.ammo.bullets <= 0) this.dryFire('Machine gun out of ammo — press 1 for torpedoes');
      else if (this.mg.trigger()) {
        this.ammo.useBullet();
        this.fireMachineGun(p);
      }
    }
  }

  private selectWeapon(w: WeaponKind): void {
    if (w === this.weapon) return;
    this.weapon = w;
    this.switchTime = WEAPON_SWITCH_TIME;
    this.deps.sound.click();
  }

  /**
   * World of Tanks style gun laying: the turret traverses toward the point under the crosshair and
   * the gun elevates to hit it; dispersion grows with movement and traverse and shrinks over the
   * aim time.
   */
  private aimGun(dt: number): void {
    const p = this.player;
    if (this.aimPoint) {
      const ax = this.aimPoint.x - p.x;
      const az = this.aimPoint.z - p.z;
      p.aimYaw = yawTo(ax, az);
      const dist = Math.max(1, Math.hypot(ax, az) - p.mesh.barrelLength);
      p.aimPitch = clamp(
        ballisticPitch(dist, this.aimPoint.y - p.muzzleY()),
        GUNNERY.minElevation,
        GUNNERY.maxElevation,
      );
    } else {
      p.aimYaw = this.aimYaw;
      p.aimPitch = 0;
    }
    const turretSpeed = dt > 0 ? Math.abs(wrapAngle(p.turretYaw - this.lastTurretYaw)) / dt : 0;
    this.lastTurretYaw = p.turretYaw;
    const target =
      GUNNERY.base * (p.crewShock > 0 ? 1.6 : 1) +
      GUNNERY.moving * Math.min(1, Math.abs(p.speed) / PLAYER_STATS.maxSpeed) +
      GUNNERY.hullTurn * Math.min(1, p.turnRate / PLAYER_STATS.turnRate) +
      GUNNERY.turretTurn * Math.min(1, turretSpeed / PLAYER_STATS.turretRate);
    const aimTime = GUNNERY.aimTime * (p.crewShock > 0 ? 1.5 : 1);
    this.dispersion =
      this.dispersion > target ? target + (this.dispersion - target) * Math.exp(-dt / aimTime) : target;
  }

  private dryFire(message: string): void {
    if (this.time - this.emptyClickAt < 1.2) return;
    this.emptyClickAt = this.time;
    this.deps.sound.click();
    this.deps.hud.message('', message, 1.5);
  }

  private allTanks(): Tank[] {
    const list = this.enemies.map((c) => c.tank);
    if (this.player.alive && !this.demo) list.push(this.player);
    return list;
  }

  private rammed: Prop[] = [];

  private collideTanks(dt: number): void {
    const tanks = this.allTanks();
    for (let i = 0; i < tanks.length; i++)
      for (let j = i + 1; j < tanks.length; j++) {
        const a = tanks[i];
        const b = tanks[j];
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const r = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2) || 0.01;
        const push = (r - d) / 2;
        a.x += (dx / d) * push;
        a.z += (dz / d) * push;
        b.x -= (dx / d) * push;
        b.z -= (dz / d) * push;
      }
    for (const t of tanks) {
      this.rammed.length = 0;
      this.world.resolveTank(t, t.radius, this.rammed);
      t.groundUpdate(this.world.terrain, dt);
      for (const prop of this.rammed) this.ram(t, prop);
      t.commitVelocity(dt);
      // Tread marks every ~0.7 m.
      if (t.odometer > 0.7) {
        t.odometer = 0;
        const sx = Math.cos(t.yaw) * 1.35 * (t.def?.scale ?? 1);
        const sz = -Math.sin(t.yaw) * 1.35 * (t.def?.scale ?? 1);
        this.treads.add(t.x + sx, t.z + sz, t.yaw, 0.6, 0.45);
        this.treads.add(t.x - sx, t.z - sz, t.yaw, 0.6, 0.45);
      }
    }
  }

  private ram(t: Tank, prop: Prop): void {
    const dirX = forwardX(t.yaw) * Math.sign(t.speed || 1);
    const dirZ = forwardZ(t.yaw) * Math.sign(t.speed || 1);
    this.world.destroy(prop);
    if (prop.kind === 'tree') {
      this.city.fellTree(prop, dirX, dirZ);
      this.particles.emit('debris', prop.x, 3, prop.z, 8, 2);
      this.deps.sound.impact(prop, 'wood');
    } else {
      prop.crushed = true;
      this.city.refresh(prop);
      this.particles.emit('debris', prop.x, 0.8, prop.z, 10, 1.5);
      this.particles.emit('spark', prop.x, 0.8, prop.z, 8, 1);
      this.deps.sound.impact(prop, 'metal');
    }
    t.speed *= 0.6;
    if (t.isPlayer) {
      this.session.score.prop();
      this.rig.shake(0.15);
      // Crashing through things is loud.
      this.makeNoise(25);
    }
    this.events.emit('propDestroyed', { tile: prop.tile, kind: prop.kind, byPlayer: t.isPlayer });
  }

  // ------------------------------------------------------------------ stealth & squads

  /** A point displaced randomly by up to `radius` metres. */
  private blur(p: Point, radius: number): Point {
    const a = this.rng.range(0, Math.PI * 2);
    const r = this.rng.range(0, radius);
    return { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r };
  }

  /** Hearing gives a direction, not a fix: the further away the listener, the vaguer the position. */
  private hearingError(distance: number): number {
    return clamp(distance * STEALTH.hearingError, STEALTH.hearingErrorMin, STEALTH.hearingErrorMax);
  }

  /** The player made noise: squads within `range` investigate; nearby observers with sight get a bump. */
  private makeNoise(range: number): void {
    const p = this.player;
    for (const squad of this.squads) {
      let nearest = Infinity;
      for (const t of squad.alive) nearest = Math.min(nearest, Math.hypot(t.x - p.x, t.z - p.z));
      if (nearest >= range) continue;
      const err = this.hearingError(nearest);
      squad.hear(this.blur(p, err), this.time, err);
    }
    for (const c of this.enemies) {
      const d = Math.hypot(c.tank.x - p.x, c.tank.z - p.z);
      if (d < range * 0.6 && this.world.lineOfSight(c.tank.x, c.tank.z, p.x, p.z)) c.detection.bump(0.5);
    }
  }

  private updateSquads(dt: number): void {
    const radio = this.commsUp();
    for (const squad of this.squads) {
      squad.update(dt, this.time);
      const engaged = squad.alert === 'engaged';
      if (engaged && !this.wasEngaged.get(squad)) {
        this.timesSpotted++;
        if (squad.lastKnown)
          this.relays.push({ at: this.time + STEALTH.radioDelay, pos: squad.lastKnown, from: squad });
        if (this.warnCooldown <= 0) {
          this.deps.sound.alarm();
          this.deps.hud.message('', 'You have been spotted!', 1.6);
          this.warnCooldown = 4;
        }
      }
      this.wasEngaged.set(squad, engaged);
    }
    // Contact reports: squads close by hear it directly; a standing command post dispatches only the
    // nearest free patrol to investigate. Garrisons stay at their posts either way.
    for (let i = this.relays.length - 1; i >= 0; i--) {
      const r = this.relays[i];
      if (this.time < r.at) continue;
      this.relays.splice(i, 1);
      const leader = r.from.leader;
      for (const squad of this.squads) {
        if (squad === r.from) continue;
        const l = squad.leader;
        if (leader && l && Math.hypot(l.x - leader.x, l.z - leader.z) < STEALTH.shoutRange)
          squad.hear(this.blur(r.pos, 8), this.time, 8);
      }
      if (!radio || this.time - this.lastDispatchAt < STEALTH.dispatchCooldown) continue;
      let dispatch: Squad | null = null;
      let best = Infinity;
      for (const squad of this.squads) {
        const l = squad.leader;
        if (squad === r.from || squad.role === 'garrison' || squad.alert !== 'calm' || !l) continue;
        const d = Math.hypot(l.x - r.pos.x, l.z - r.pos.z);
        if (d < best) {
          best = d;
          dispatch = squad;
        }
      }
      if (dispatch) {
        dispatch.hear(this.blur(r.pos, 15), this.time, 15);
        this.lastDispatchAt = this.time;
      }
    }
    this.squads = this.squads.filter((s) => !s.wiped);
  }

  /** Command posts relay contacts only while they are standing. */
  private commsUp(): boolean {
    return this.mission.standing('radio').length > 0;
  }

  /** Freshest visual fix any squad has on the player. */
  private freshestContact(maxAge: number): Point | null {
    let best: Squad | null = null;
    for (const s of this.squads)
      if (s.inContact(this.time, maxAge) && (!best || s.lastSeenAt > best.lastSeenAt)) best = s;
    return best?.lastKnown ?? null;
  }

  private updateArtillery(dt: number): void {
    const target = this.freshestContact(ARTILLERY.freshness);
    for (const battery of this.batteries.values()) {
      const barrage = battery.update(dt, target);
      if (!barrage) continue;
      this.flashes.flash(battery.x, 3, battery.z, 160, 0.15, 25);
      this.particles.emit('smoke', battery.x, 3, battery.z, 6, 1);
      this.deps.sound.cannon({ x: battery.x, z: battery.z });
      for (const s of barrage) this.strikes.push({ ...s, marker: this.makeStrikeMarker(s.x, s.z) });
      if (this.warnCooldown <= 0) {
        this.deps.hud.message('', 'Incoming artillery — keep moving!', 1.8);
        this.deps.sound.incoming();
        this.warnCooldown = 2.5;
      }
    }
  }

  private makeStrikeMarker(x: number, z: number): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(ARTILLERY.radius * 0.85, ARTILLERY.radius, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3b2a, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    m.position.set(x, 0.07, z);
    this.scene.add(m);
    return m;
  }

  private updateStrikes(dt: number): void {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.t -= dt;
      const mat = s.marker.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.35 + 0.35 * Math.abs(Math.sin(s.t * (s.t < 1 ? 14 : 6)));
      if (s.t > 0) continue;
      this.scene.remove(s.marker);
      s.marker.geometry.dispose();
      mat.dispose();
      this.strikes.splice(i, 1);
      this.boom(s.x, 0.5, s.z, 1.4);
      this.deps.sound.explosion(s, 1.2);
      this.shakeFrom(s.x, s.z, 1);
      for (const t of this.allTanks()) {
        const d = Math.max(0, Math.hypot(t.x - s.x, t.z - s.z) - t.radius);
        const dmg = splashDamage(ARTILLERY.damage, ARTILLERY.radius, d);
        if (dmg > 0) this.damageTank(t, dmg, false, false, s.x, s.z);
      }
      for (const car of this.world.carsNear(s.x, s.z, 4)) this.world.hitProp(car, 1, false);
    }
  }

  private updateReinforcements(dt: number): void {
    const contact = this.freshestContact(STEALTH.memory);
    // Reinforcements arrive at a gate well away from the player and out of sight; if there is none,
    // they wait (the timer pauses) instead of appearing next to the player.
    const p = this.player;
    const gate = this.world.level.enemyGates
      .map((g) => this.center(g))
      .filter(
        (g) =>
          Math.hypot(g.x - p.x, g.z - p.z) >= STEALTH.reinforcementMinDistance &&
          !this.world.lineOfSight(p.x, p.z, g.x, g.z),
      )
      .sort((a, b) => Math.hypot(b.x - p.x, b.z - p.z) - Math.hypot(a.x - p.x, a.z - p.z))[0];
    if (!gate || !this.reinforcements.update(dt, !!contact, this.commsUp())) return;
    if (this.spawnSquad(gate, 'reinforcement', contact ?? undefined)) {
      this.deps.hud.message('', 'Enemy reinforcements inbound from the north', 2);
      this.deps.sound.alarm();
    }
  }

  // ------------------------------------------------------------------ combat

  private fire(t: Tank): void {
    const isPlayer = t.isPlayer;
    const rapid = isPlayer && this.effects.has('rapid');
    const ap = isPlayer && this.effects.has('ap');
    // The shot lands somewhere inside the current aiming circle (biased toward the centre).
    let yawErr = 0;
    let pitchErr = 0;
    if (isPlayer) {
      const r = this.dispersion * Math.pow(Math.random(), 0.7);
      const a = Math.random() * Math.PI * 2;
      yawErr = r * Math.cos(a);
      pitchErr = r * Math.sin(a);
    }
    const s = t.fire((rapid ? 0.5 : 1) * t.modules.reloadMult, yawErr, pitchErr);
    if (isPlayer) this.dispersion += GUNNERY.afterShot;
    this.shells.spawn({
      ...s,
      kind: isPlayer ? 'torpedo' : 'shell',
      owner: t,
      damage: t.stats.damage * (ap ? AP_DAMAGE_MULT : 1),
      ap,
    });
    const dx = s.vx / SHELL_SPEED;
    const dz = s.vz / SHELL_SPEED;
    this.particles.emitDir('flash', s.x, s.y, s.z, dx, dz, 2, 4);
    this.particles.emitDir('fire', s.x, s.y, s.z, dx, dz, 3, 6);
    this.flashes.flash(s.x, s.y, s.z, isPlayer ? 90 : 60, 0.09, 16, 0xffc070);
    this.particles.emitDir('smoke', s.x, s.y, s.z, dx, dz, 4, 3);
    this.deps.sound.cannon(isPlayer ? null : t);
    if (isPlayer) {
      this.rig.shake(0.22);
      this.lastFireAt = this.time;
      this.makeNoise(STEALTH.torpedoNoise);
    }
    this.events.emit('shellFired', { x: s.x, y: s.y, z: s.z, byPlayer: isPlayer });
  }

  private mgShots = 0;

  private fireMachineGun(t: Tank): void {
    // Aiming steadies the coaxial gun.
    const s = t.machineGun(
      MACHINE_GUN.speed,
      MACHINE_GUN.spread * (this.zooming ? 0.5 : 1) + this.dispersion * 0.5,
    );
    this.shells.spawn({
      ...s,
      kind: 'bullet',
      owner: t,
      damage: MACHINE_GUN.damage,
      ap: false,
      life: MACHINE_GUN.life,
    });
    const dx = s.vx / MACHINE_GUN.speed;
    const dz = s.vz / MACHINE_GUN.speed;
    this.particles.emitDir('spark', s.x, s.y, s.z, dx, dz, 2, 10);
    if (this.mgShots++ % 3 === 0) {
      this.particles.emitDir('flash', s.x, s.y, s.z, dx, dz, 1, 2);
      this.flashes.flash(s.x, s.y, s.z, 20, 0.05, 8, 0xffd27a);
    }
    this.deps.sound.machineGun();
    this.rig.shake(0.03);
    this.lastFireAt = this.time;
    if (this.time - this.lastMgNoiseAt > 0.5) {
      this.lastMgNoiseAt = this.time;
      this.makeNoise(STEALTH.mgNoise);
    }
    this.events.emit('shellFired', { x: s.x, y: s.y, z: s.z, byPlayer: true });
  }

  /** Smoke and flame trailing behind torpedoes in flight. */
  private projectileTrails(): void {
    for (const s of this.shells.shells) {
      if (!s.active || s.kind !== 'torpedo') continue;
      this.particles.emit('smoke', s.x, s.y, s.z, 1, 0.15, 0.3);
      this.particles.emit('fire', s.x, s.y, s.z, 1, 0.05, 0.25);
    }
  }

  /** Torpedo detonation: blast effects plus splash damage to tanks other than the one hit directly. */
  private torpedoBlast(s: Shell, direct: Tank | null): void {
    this.particles.explosion(s.x, Math.max(0.3, s.y), s.z, 0.7);
    this.flashes.flash(s.x, s.y + 1, s.z, 140, 0.3, 18);
    this.scorches.add(s.x, s.z, Math.random() * 6.28, 2.6);
    this.deps.sound.explosion(s, 0.6);
    for (const t of this.allTanks()) {
      if (t === direct || t === s.owner) continue;
      const d = Math.max(0, Math.hypot(t.x - s.x, t.z - s.z) - t.radius);
      const dmg = splashDamage(TORPEDO.splashDamage, TORPEDO.splashRadius, d);
      if (dmg > 0) this.damageTank(t, dmg, s.owner.isPlayer, false, s.x, s.z);
    }
  }

  private shellCollide(s: Shell, px: number, py: number, pz: number): boolean {
    const hit = this.projectileHit(s, px, py, pz);
    if (hit !== false && s.kind === 'torpedo') this.torpedoBlast(s, hit === true ? null : hit);
    return hit !== false;
  }

  /** Returns false (no hit), true (hit the world) or the tank that was hit. */
  private projectileHit(s: Shell, px: number, py: number, pz: number): boolean | Tank {
    // Whizz-by audio when an enemy shell passes close to the player.
    if (!s.whizzed && !s.owner.isPlayer && this.player.alive) {
      const d = Math.hypot(s.x - this.player.x, s.z - this.player.z);
      if (d < 6) {
        s.whizzed = true;
        this.deps.sound.whizz(s);
      }
    }
    if (this.world.terrain.surfaceHit(s.x, s.y, s.z)) {
      const tile = this.world.tileAt(s.x, s.z);
      const water = (tile >= 0 && this.world.props[tile]?.kind === 'water') || this.world.terrain.isWater(s.x, s.z);
      this.impactFx(s.x, this.world.groundY(s.x, s.z) + 0.1, s.z, water ? 'water' : 'ground', s);
      return true;
    }
    // Segment vs the armor boxes of every nearby tank; the earliest entry wins.
    let best: { tank: Tank; hit: ArmorHit } | null = null;
    for (const t of this.allTanks()) {
      if (t === s.owner) continue;
      const scale = t.def?.scale ?? 1;
      if (Math.hypot(s.x - t.x, s.z - t.z) > 7 * scale) continue;
      const hit = intersectTank([px, py, pz], [s.x, s.y, s.z], t, t.enemyType ?? 'player', scale);
      if (hit && (!best || hit.t < best.hit.t)) best = { tank: t, hit };
    }
    if (best) {
      [s.x, s.y, s.z] = best.hit.point;
      this.shellHitsTank(s, best.tank, best.hit);
      return best.tank;
    }
    const prop = this.world.shellHit(s.x, s.y, s.z);
    if (prop) {
      this.shellHitsProp(s, prop);
      return true;
    }
    return false;
  }

  private shellHitsTank(s: Shell, t: Tank, hit: ArmorHit): void {
    const byPlayer = s.owner.isPlayer;
    if (!byPlayer && !t.isPlayer) {
      this.impactFx(s.x, s.y, s.z, 'metal', s);
      return; // no friendly fire between enemies
    }
    if (t.isPlayer && (this.insertionShield > 0 || this.effects.has('shield'))) {
      this.impactFx(s.x, s.y, s.z, 'metal', s);
      this.particles.emit('sparkle', s.x, s.y, s.z, 10, 0.5);
      return;
    }
    const shell = byPlayer
      ? s.kind === 'bullet'
        ? MG_SHELL
        : { pen: PLAYER_SHELL.pen * (s.ap ? AP_PEN_MULT : 1), caliber: PLAYER_SHELL.caliber }
      : { pen: s.owner.def!.pen, caliber: s.owner.def!.caliber };
    const outcome = resolveShot(hit, shell, t.enemyType ?? 'player', this.rng);
    this.impactFx(s.x, s.y, s.z, 'metal', s);
    if (outcome.result === 'ricochet') {
      this.particles.emit('spark', s.x, s.y, s.z, s.kind === 'bullet' ? 3 : 18, 0.2, 1.3);
      if (s.kind !== 'bullet') this.deps.sound.impact(s, 'metal');
    }
    let dmg = 0;
    if (outcome.result === 'pen') {
      dmg = s.damage * outcome.damageMult;
      this.damageTank(
        t,
        dmg,
        byPlayer,
        hit.zone === 'rear' || hit.zone === 'engineDeck',
        s.owner.x,
        s.owner.z,
      );
    }
    if (outcome.crit && t.alive) this.applyCrit(t, outcome.crit, byPlayer);
    if (s.kind !== 'bullet' || outcome.result === 'pen')
      this.shotFeedback(t, byPlayer, outcome.result, hit, dmg, outcome.crit);
    // A hit enemy knows roughly which direction the shot came from.
    if (byPlayer && !t.isPlayer) {
      const squad = this.enemies.find((c) => c.tank === t)?.squad;
      const err = this.hearingError(Math.hypot(s.owner.x - t.x, s.owner.z - t.z));
      squad?.hear(this.blur({ x: s.owner.x, z: s.owner.z }, err), this.time, err);
    }
  }

  /** WoT-style hit callouts for the player's shots and for hits on the player. */
  private shotFeedback(
    t: Tank,
    byPlayer: boolean,
    result: 'ricochet' | 'noPen' | 'pen' | 'tracks',
    hit: ArmorHit,
    dmg: number,
    crit: Crit | null,
  ): void {
    const zone = ZONE_LABEL[hit.zone];
    const critText: Record<Crit, string> = {
      ammo: 'ammo rack',
      engine: 'engine',
      fire: 'fire',
      turret: 'turret ring',
      tracks: 'tracks',
      crew: 'crew',
    };
    let text: string;
    let tone: 'good' | 'bad' | 'neutral';
    if (byPlayer) {
      text =
        result === 'ricochet'
          ? `Ricochet — ${zone}`
          : result === 'noPen'
            ? `Didn't penetrate — ${zone}`
            : result === 'tracks'
              ? `Hit the tracks${crit ? ' — de-tracked!' : ''}`
              : `Penetration — ${zone} −${Math.round(dmg)}${crit ? ` · ${critText[crit]} hit` : ''}`;
      tone = result === 'pen' || crit ? 'good' : result === 'ricochet' ? 'neutral' : 'bad';
    } else {
      text =
        result === 'ricochet'
          ? `Their shot ricocheted off your ${zone}`
          : result === 'noPen'
            ? `Your ${zone} held`
            : result === 'tracks'
              ? `Your tracks absorbed the hit`
              : `Penetrated your ${zone} −${Math.round(dmg)}`;
      tone = result === 'pen' ? 'bad' : 'good';
    }
    void t;
    this.deps.hud.feed(text, tone);
  }

  /** Critical damage from a penetration (or a track hit). */
  private applyCrit(t: Tank, crit: Crit, byPlayer: boolean): void {
    const m = t.modules;
    switch (crit) {
      case 'tracks':
        m.damaged.tracks = true;
        if (!t.isPlayer) t.detracked = MODULES.detrackTime;
        break;
      case 'turret':
        m.damaged.turret = true;
        break;
      case 'engine':
        m.damaged.engine = true;
        break;
      case 'ammo':
        if (!t.isPlayer && this.rng.chance(MODULES.ammoDetonation)) {
          this.deps.hud.feed('Ammo rack detonation!', 'good');
          this.damageTank(t, t.hp + 1, byPlayer, false, t.x, t.z);
          this.boom(t.x, 2.5, t.z, 2.2);
          return;
        }
        m.damaged.ammo = true;
        break;
      case 'fire':
        t.burning = MODULES.fireTime;
        break;
      case 'crew':
        t.crewShock = MODULES.crewShock;
        break;
    }
    if (t.isPlayer) {
      const msg: Record<Crit, string> = {
        tracks: MODULE_LABEL.tracks,
        turret: MODULE_LABEL.turret,
        engine: MODULE_LABEL.engine,
        ammo: MODULE_LABEL.ammo,
        fire: 'Fire! Hold R while stopped to extinguish',
        crew: 'Commander wounded — aiming is slower',
      };
      this.deps.hud.message('', msg[crit], 2.2);
      this.deps.sound.alarm();
    }
  }

  /** Fires, shaken crews, track repairs and enemy field repairs. */
  private burnAcc = new Map<Tank, number>();
  private enemyRepair = new Map<Tank, number>();

  private tickConditions(t: Tank, dt: number): void {
    t.crewShock = Math.max(0, t.crewShock - dt);
    if (t.detracked > 0) t.detracked = Math.max(0, t.detracked - dt);
    if (t.burning > 0) {
      t.burning = Math.max(0, t.burning - dt);
      if (Math.random() < dt * 12) this.particles.emit('fire', t.x, 2, t.z, 1, 1.2);
      const acc = (this.burnAcc.get(t) ?? 0) + dt;
      if (acc >= 1) {
        this.damageTank(t, MODULES.fireDamage, !t.isPlayer, false, t.x, t.z);
        this.burnAcc.set(t, acc - 1);
      } else this.burnAcc.set(t, acc);
    }
    if (!t.isPlayer && t.modules.anyDamaged) {
      // Enemy crews patch up their modules after a while.
      const r = (this.enemyRepair.get(t) ?? 0) + dt;
      if (r > 12) {
        t.modules.repairAll();
        this.enemyRepair.set(t, 0);
      } else this.enemyRepair.set(t, r);
    }
  }

  private damageTank(
    t: Tank,
    dmg: number,
    byPlayer: boolean,
    rear: boolean,
    fromX: number,
    fromZ: number,
  ): void {
    if (!t.alive) return;
    if (t.isPlayer && (this.insertionShield > 0 || this.effects.has('shield'))) return;
    t.hp -= dmg;
    t.hitFlash = 0.12;
    if (t.isPlayer) {
      const rel = wrapAngle(yawTo(fromX - t.x, fromZ - t.z) - this.aimYaw);
      this.deps.hud.damageFrom(rel);
      this.rig.shake(0.45);
    } else if (byPlayer) {
      this.deps.hud.hit();
      this.deps.sound.hitConfirm();
    }
    this.events.emit('tankHit', { targetId: t.id, byPlayer, damage: dmg, fromX, fromZ });
    if (t.hp <= 0) this.destroyTank(t, byPlayer, rear);
  }

  private destroyTank(t: Tank, byPlayer: boolean, rear: boolean): void {
    t.hp = 0;
    t.setWrecked();
    this.boom(t.x, 1.5, t.z, 1.6 * (t.def?.scale ?? 1));
    this.deps.sound.explosion(t, 1.3);
    this.shakeFrom(t.x, t.z, 1.0);
    this.events.emit('tankDestroyed', {
      id: t.id,
      isPlayer: t.isPlayer,
      enemyType: t.enemyType ?? undefined,
      rearKill: rear,
      byPlayer,
      x: t.x,
      z: t.z,
    });
    if (t.isPlayer) {
      this.lose('Your tank was destroyed behind enemy lines.');
      return;
    }
    const idx = this.enemies.findIndex((c) => c.tank === t);
    if (idx >= 0) this.enemies.splice(idx, 1);
    this.wrecks.push({ tank: t, t: 0 });
    if (byPlayer && t.enemyType) {
      this.kills++;
      this.session.score.kill(t.enemyType, rear);
    }
    if (t.bonus) this.dropPickup(t.x, t.z);
  }

  private shellHitsProp(s: Shell, prop: Prop): void {
    const byPlayer = s.owner.isPlayer;
    const material =
      prop.kind === 'tree'
        ? 'wood'
        : prop.kind === 'steel' || prop.kind === 'car' || prop.kind === 'depot' || prop.kind === 'artillery'
          ? 'metal'
          : 'concrete';
    this.impactFx(s.x, s.y, s.z, material, s);
    let hits = s.ap ? 2 : 1;
    if (s.kind === 'bullet') {
      // Bullets can't hurt structures, but sustained fire slowly wrecks a target.
      if (!this.world.isObjective(prop) || !byPlayer) return;
      const n = (this.mgHitsOnTarget.get(prop.tile) ?? 0) + 1;
      this.mgHitsOnTarget.set(prop.tile, n % MG_ROUNDS_PER_TARGET_HIT);
      if (n < MG_ROUNDS_PER_TARGET_HIT) return;
      hits = 1;
    }
    const res = this.world.hitProp(prop, hits, s.ap);
    if (res.ignited && byPlayer) this.carIgnitedByPlayer.add(prop.tile);
    if (!res.damaged) return;
    this.city.refresh(prop);
    this.events.emit('propDamaged', { tile: prop.tile, kind: prop.kind });
    if (prop.kind === 'building' && prop.state === 'damaged')
      this.particles.emit('dust', prop.x, prop.height * 0.6, prop.z, 14, 3);
    if (this.world.isObjective(prop) && !res.destroyed) this.particles.emit('smoke', prop.x, 3, prop.z, 6, 2);
    if (res.destroyed) this.propDestroyed(prop, byPlayer, s.vx, s.vz);
  }

  private propDestroyed(prop: Prop, byPlayer: boolean, dirX: number, dirZ: number): void {
    const { sound } = this.deps;
    switch (prop.kind) {
      case 'building':
        this.particles.emit('dust', prop.x, 2, prop.z, 40, 4.5, 1.6);
        this.particles.emit('debris', prop.x, prop.height * 0.4, prop.z, 30, 4, 1.4);
        sound.collapse(prop);
        this.shakeFrom(prop.x, prop.z, 0.9);
        break;
      case 'tree':
        this.city.fellTree(prop, dirX, dirZ);
        sound.impact(prop, 'wood');
        break;
      case 'depot':
      case 'artillery':
      case 'radio':
        this.objectiveDestroyed(prop);
        break;
      default:
        this.particles.emit('debris', prop.x, 1, prop.z, 18, 3);
        this.particles.emit('dust', prop.x, 1, prop.z, 12, 3);
        sound.impact(prop, prop.kind === 'steel' ? 'metal' : 'concrete');
    }
    if (byPlayer) this.session.score.prop();
    this.events.emit('propDestroyed', { tile: prop.tile, kind: prop.kind, byPlayer });
  }

  private objectiveDestroyed(prop: Prop): void {
    const o = this.mission.destroy(prop.tile);
    if (!o) return;
    const kind = o.kind as ObjectiveKind;
    this.session.score.objective(kind);
    this.boom(prop.x, 2, prop.z, kind === 'depot' ? 3 : 2);
    this.particles.emit('debris', prop.x, 2, prop.z, 30, 3, 1.5);
    this.deps.sound.explosion(prop, 2);
    this.shakeFrom(prop.x, prop.z, 1.2);
    let detail = '';
    if (kind === 'depot') {
      // Secondary fuel explosion hurts anything parked nearby — including you.
      for (const t of this.allTanks()) {
        const d = Math.max(0, Math.hypot(t.x - prop.x, t.z - prop.z) - t.radius);
        const dmg = splashDamage(DEPOT_BLAST.damage, DEPOT_BLAST.radius, d);
        if (dmg > 0) this.damageTank(t, dmg, true, false, prop.x, prop.z);
      }
      for (const car of this.world.carsNear(prop.x, prop.z, DEPOT_BLAST.radius))
        this.world.hitProp(car, 1, false);
      this.reinforcements.cut(1);
      detail = 'Fuel shortage: fewer reinforcements';
    } else if (kind === 'artillery') {
      this.batteries.delete(prop.tile);
      detail = 'Their guns are silent';
    } else {
      detail = this.commsUp() ? 'One command post left' : 'Enemy communications down: no more reinforcements';
    }
    this.makeNoise(STEALTH.torpedoNoise);
    if (this.mission.complete)
      this.deps.hud.message('All targets destroyed', 'Reach the extraction point (green beacon)', 3.5);
    else this.deps.hud.message(`${OBJECTIVES[kind].name} destroyed`, detail, 2.5);
  }

  private explodeCar(car: Prop): void {
    const byPlayer = this.carIgnitedByPlayer.has(car.tile);
    this.city.refresh(car);
    this.boom(car.x, 1, car.z, 1.3);
    this.deps.sound.explosion(car, 1);
    this.shakeFrom(car.x, car.z, 0.7);
    this.events.emit('explosion', { x: car.x, y: 1, z: car.z, size: 1.3 });
    this.events.emit('propDestroyed', { tile: car.tile, kind: 'car', byPlayer });
    if (byPlayer) this.session.score.prop();
    for (const t of this.allTanks()) {
      const d = Math.max(0, Math.hypot(t.x - car.x, t.z - car.z) - t.radius);
      const dmg = splashDamage(CAR_EXPLOSION.damage, CAR_EXPLOSION.radius, d);
      if (dmg > 0) this.damageTank(t, dmg, byPlayer, false, car.x, car.z);
    }
    // Chain reaction: nearby cars catch fire with a short fuse.
    for (const other of this.world.carsNear(car.x, car.z, CAR_EXPLOSION.radius + 2)) {
      if (other.fuse < 0) {
        this.world.hitProp(other, 1, false);
        other.fuse = this.rng.range(0.25, 0.55);
        if (byPlayer) this.carIgnitedByPlayer.add(other.tile);
      }
    }
  }

  private burnEffects(dt: number): void {
    this.smokeTimer -= dt;
    const puff = this.smokeTimer <= 0;
    if (puff) this.smokeTimer = 0.25;
    for (const p of this.world.props) {
      if (!p) continue;
      if (p.kind === 'car' && p.fuse >= 0) this.particles.emit('fire', p.x, 1.4, p.z, 1, 1);
      else if (puff && p.state !== 'intact' && Math.random() < 0.35) {
        if (p.kind === 'building' && p.state === 'damaged')
          this.particles.emit(
            'smoke',
            p.x + (Math.random() - 0.5) * 3,
            p.height * 0.6,
            p.z + (Math.random() - 0.5) * 3,
            1,
            1,
          );
        else if (this.world.isObjective(p)) {
          this.particles.emit('smoke', p.x, 2, p.z, 1, 2);
          if (p.kind === 'depot') this.particles.emit('fire', p.x, 1, p.z, 2, 2);
        }
      }
    }
    if (puff) {
      for (const c of this.enemies)
        if (c.tank.hp < c.tank.stats.hp * 0.4) this.particles.emit('smoke', c.tank.x, 2, c.tank.z, 1, 0.5);
      if (this.player.alive && (this.player.hp < 35 || this.modules.damaged.engine))
        this.particles.emit('smoke', this.player.x, 2, this.player.z, 1, 0.5);
    }
  }

  private impactFx(
    x: number,
    y: number,
    z: number,
    material: 'metal' | 'concrete' | 'wood' | 'ground' | 'water',
    s: Shell,
  ): void {
    if (s.kind === 'bullet') {
      if (material === 'water') this.particles.emit('water', x, 0.2, z, 2, 0.2, 0.4);
      else this.particles.emit(material === 'ground' ? 'dust' : 'spark', x, y, z, 2, 0.2, 0.35);
      return;
    }
    if (material === 'water') {
      this.particles.emit('water', x, 0.2, z, 16, 0.6);
      this.deps.sound.impact({ x, z }, 'ground');
      return;
    }
    this.particles.emit('spark', x, y, z, material === 'metal' ? 14 : 6, 0.2);
    this.particles.emit(material === 'ground' ? 'dust' : 'smoke', x, y, z, 5, 0.5, 0.6);
    if (material !== 'metal') this.particles.emit('debris', x, y, z, 4, 0.3, 0.6);
    this.particles.emit('flash', x, y, z, 1, 0.2, 0.5);
    if (material === 'ground') this.scorches.add(x, z, Math.random() * 6.28, 1.6);
    this.deps.sound.impact({ x, z }, material);
    this.events.emit('shellImpact', { x, y, z, material });
    if (s.owner.isPlayer && material !== 'ground') this.shakeFrom(x, z, 0.08);
  }

  /** Explosion effects: particles, a light flash and a scorch mark. */
  private boom(x: number, y: number, z: number, size: number): void {
    this.particles.explosion(x, y, z, size);
    this.flashes.flash(x, y + 1.5, z, 220 * size, 0.45 + size * 0.15, 18 + size * 8);
    this.scorches.add(x, z, Math.random() * 6.28, 3.2 * size + 1.5);
  }

  private shakeFrom(x: number, z: number, amount: number): void {
    const d = Math.hypot(x - this.player.x, z - this.player.z);
    if (d < 40) this.rig.shake(amount * (1 - d / 40));
  }

  // ------------------------------------------------------------------ pickups & supplies

  private dropPickup(x: number, z: number): void {
    const kind = pickWeighted(POWERUPS, this.rng);
    const mesh = makePickupMesh(POWERUPS[kind].color).root;
    mesh.position.set(x, 1.5, z);
    this.scene.add(mesh);
    this.pickups.push({ kind, x, z, age: 0, mesh });
    this.deps.hud.message('', `${POWERUPS[kind].name} dropped`, 1.4);
  }

  private updatePickups(dt: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += dt;
      p.mesh.rotation.y += dt * 1.8;
      p.mesh.position.y = 1.5 + Math.sin(p.age * 3) * 0.25;
      p.mesh.visible = p.age < POWERUP_LIFETIME - 3 || Math.floor(p.age * 6) % 2 === 0;
      const taken = this.player.alive && Math.hypot(this.player.x - p.x, this.player.z - p.z) < 3;
      if (taken) this.collect(p.kind);
      if (taken || p.age > POWERUP_LIFETIME) {
        this.scene.remove(p.mesh);
        p.mesh.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.pickups.splice(i, 1);
      }
    }
  }

  private updateSupplies(): void {
    const p = this.player;
    if (!p.alive) return;
    for (let i = this.supplies.length - 1; i >= 0; i--) {
      const s = this.supplies[i];
      s.mesh.rotation.y += 0.004;
      if (Math.hypot(p.x - s.x, p.z - s.z) > 3) continue;
      const needsHull = p.hp < p.stats.hp;
      if (this.ammo.full && !needsHull) continue;
      this.ammo.refill(SUPPLY.torpedoes, SUPPLY.bullets);
      p.hp = Math.min(p.stats.hp, p.hp + SUPPLY.hull);
      this.deps.sound.pickup();
      this.particles.emit('sparkle', s.x, 1.5, s.z, 24, 2);
      this.deps.hud.message('', 'Resupplied: ammunition and spare plating', 1.8);
      this.scene.remove(s.mesh);
      s.mesh.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.supplies.splice(i, 1);
    }
  }

  private collect(kind: PowerUpKind): void {
    const p = this.player;
    const def = POWERUPS[kind];
    this.deps.sound.pickup();
    this.particles.emit('sparkle', p.x, 2, p.z, 24, 2);
    this.deps.hud.message('', def.name, 1.6);
    this.events.emit('powerUpCollected', { kind });
    switch (kind) {
      case 'repair':
        p.hp = Math.min(p.stats.hp, p.hp + REPAIR_AMOUNT);
        this.modules.repairAll();
        break;
      case 'ammo':
        this.ammo.refill(AMMO_CACHE.torpedoes, AMMO_CACHE.bullets);
        break;
      case 'airstrike': {
        // Hits every enemy within 70 m of the player.
        this.rig.shake(0.8);
        for (const c of [...this.enemies]) {
          if (Math.hypot(c.tank.x - p.x, c.tank.z - p.z) > 70) continue;
          this.boom(c.tank.x, 1.5, c.tank.z, 1.2);
          this.deps.sound.explosion(c.tank, 1);
          this.damageTank(c.tank, AIRSTRIKE_DAMAGE, true, false, c.tank.x, c.tank.z - 1);
        }
        break;
      }
      default:
        this.effects.activate(kind);
    }
  }

  private updateWrecks(dt: number): void {
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      w.t += dt;
      if (w.t > 6) w.tank.mesh.root.position.y = -(w.t - 6) * 1.5;
      if (Math.random() < dt * 4) this.particles.emit('smoke', w.tank.x, 2, w.tank.z, 1, 0.8);
      if (w.t > 7) {
        this.scene.remove(w.tank.mesh.root);
        w.tank.dispose();
        this.wrecks.splice(i, 1);
      }
    }
  }

  /** Enemies the player can currently see (minimap), and the player's stealth status (HUD). */
  private updateVisibility(dt: number): void {
    this.visTimer -= dt;
    if (this.visTimer > 0) return;
    this.visTimer = 0.25;
    this.visibleEnemies.clear();
    const p = this.player;
    for (const c of this.enemies) {
      const t = c.tank;
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < 22 || (d < 110 && this.world.lineOfSight(p.x, p.z, t.x, t.z))) this.visibleEnemies.add(t);
    }
    const spotted = this.squads.some((s) => s.inContact(this.time, 1.5));
    const suspicious =
      this.squads.some((s) => s.alert !== 'calm') || this.enemies.some((c) => c.detection.level > 0.15);
    this.stealth = spotted ? 'spotted' : suspicious ? 'suspected' : 'hidden';
  }

  private win(): void {
    this.state = 'won';
    this.endReason = 'Extracted with all targets destroyed.';
    this.deps.hud.message('Extraction complete', `${this.def.name}: mission accomplished`, END_DELAY);
  }

  private lose(reason: string): void {
    if (this.state !== 'playing') return;
    this.state = 'lost';
    this.endReason = reason;
    this.deps.hud.message('Mission failed', reason, END_DELAY);
  }

  // ------------------------------------------------------------------ render

  private orbit = 0;
  private lodTimer = 0;

  private get zooming(): boolean {
    return this.deps.input.aim || this.deps.input.isDown('KeyZ');
  }

  render(alpha: number, dt: number): void {
    const { hud, sound, input, camera } = this.deps;
    this.particles.setView(camera, this.deps.pixelHeight(), this.scene.fog as THREE.Fog | null);
    if (this.demo) {
      this.orbit += dt * 0.05;
      camera.position.set(Math.sin(this.orbit) * 70, 38, Math.cos(this.orbit) * 70);
      camera.lookAt(0, 0, 0);
      this.city.updateLod(camera.position.x * 0.5, camera.position.z * 0.5);
      this.lighting.follow(0, 0);
      this.lighting.sky.position.copy(camera.position);
      return;
    }
    this.player.sync(alpha);
    this.player.mesh.body.visible = !this.rig.hidesOwnTank || !this.player.alive;
    for (const c of this.enemies) {
      c.tank.sync(alpha);
      c.tank.setShadows(Math.hypot(c.tank.x - camera.position.x, c.tank.z - camera.position.z) < 55);
    }
    this.shells.render();
    const pos = this.player.interpolatedPosition(alpha, tmpV);
    this.rig.update(pos, this.aimYaw, this.aimPitch, pos.y + this.player.mesh.gunHeight, this.zooming, dt);
    this.updateAimPoint();
    this.lodTimer -= dt;
    if (this.lodTimer <= 0) {
      this.lodTimer = 0.25;
      this.city.updateLod(camera.position.x, camera.position.z);
    }
    this.lighting.follow(pos.x, pos.z);
    this.lighting.sky.position.copy(camera.position);
    if (this.headlight) this.headlight.visible = this.player.alive;

    sound.setListener(this.player.x, this.player.z, this.aimYaw);
    const turretMoving = Math.abs(wrapAngle(this.player.turretYaw - this.player.aimYaw)) > 0.02;
    sound.updateEngine(
      this.player.speed / BOOST.speed,
      turretMoving,
      this.player.alive && this.state === 'playing',
    );
    let nearest: Tank | null = null;
    let nd = Infinity;
    for (const c of this.enemies) {
      const d = Math.hypot(c.tank.x - this.player.x, c.tank.z - this.player.z);
      if (d < nd) {
        nd = d;
        nearest = c.tank;
      }
    }
    sound.updateEnemyEngine(nearest, nearest ? Math.abs(nearest.speed) / 12 : 0, this.state === 'playing');
    sound.intensity = this.stealth === 'spotted' ? 1 : this.stealth === 'suspected' ? 0.5 : 0.1;
    sound.updateMusic(dt, this.state === 'playing');

    const reload = this.player.reload / (this.player.stats.reload * (this.effects.has('rapid') ? 0.5 : 1));
    const boostReady =
      !this.modules.canBoost || this.boostTime > 0
        ? 0
        : 1 - this.boostCooldown / (BOOST.duration + BOOST.cooldown);
    hud.update(
      {
        hp: this.player.hp,
        maxHp: this.player.stats.hp,
        boostReady,
        score: this.session.score.total,
        kills: this.kills,
        reload: clamp(reload, 0, 1),
        effects: this.effects.list(),
        firstPerson: this.rig.isFirstPerson,
        weapon: this.weapon,
        switching: this.switchTime > 0,
        aiming: this.zooming,
        mgHeat: this.mg.heat,
        mgOverheated: this.mg.locked > 0,
        torpedoes: this.ammo.torpedoes,
        maxTorpedoes: this.ammo.maxTorpedoes,
        bullets: this.ammo.bullets,
        modules: this.modules.damaged,
        repair: this.modules.anyDamaged ? this.modules.repairProgress : -1,
        stealth: this.stealth,
        detection: Math.min(1, Math.max(0, ...this.enemies.map((c) => c.detection.level))),
        objectives: this.mission.objectives.map((o) => ({
          name: OBJECTIVES[o.kind].name,
          done: o.destroyed,
        })),
        extraction: this.mission.complete,
      },
      dt,
    );
    this.updateGunMarker();

    this.minimap.setExpanded(input.isDown('Tab'));
    const blips: MapBlip[] = [];
    for (const t of this.visibleEnemies) if (t.alive) blips.push({ x: t.x, z: t.z, kind: 'enemy' });
    for (const o of this.mission.objectives)
      blips.push({ x: o.x, z: o.z, kind: o.destroyed ? 'target-done' : 'target' });
    for (const s of this.supplies) blips.push({ x: s.x, z: s.z, kind: 'supply' });
    for (const p of this.pickups) blips.push({ x: p.x, z: p.z, kind: 'pickup' });
    for (const s of this.strikes) blips.push({ x: s.x, z: s.z, kind: 'strike' });
    const e = this.mission.extraction;
    blips.push({ x: e.x, z: e.z, kind: this.mission.complete ? 'extraction' : 'extraction-locked' });
    blips.push({ x: this.player.x, z: this.player.z, kind: 'player', yaw: this.aimYaw });
    this.minimap.draw(blips, dt, this.time);
  }

  /**
   * Casts a ray from the camera through the crosshair: the first tank, prop or ground it meets is
   * what the gun lays on. When it is an enemy tank, previews whether the shot would penetrate there.
   */
  private updateAimPoint(): void {
    const cam = this.deps.camera;
    const o = cam.position;
    const d = cam.getWorldDirection(tmpDir);
    const maxDist = 320;
    const end: [number, number, number] = [o.x + d.x * maxDist, o.y + d.y * maxDist, o.z + d.z * maxDist];
    let tankT = 1;
    let tank: Tank | null = null;
    let tankHit: ArmorHit | null = null;
    for (const c of this.enemies) {
      const t = c.tank;
      const hit = intersectTank([o.x, o.y, o.z], end, t, t.enemyType!, t.def?.scale ?? 1);
      if (hit && hit.t < tankT) {
        tankT = hit.t;
        tank = t;
        tankHit = hit;
      }
    }
    // March through props and ground up to the tank (if any).
    const limit = tankT * maxDist;
    let dist = limit;
    for (let r = 1; r < limit; r += 0.5) {
      const x = o.x + d.x * r;
      const y = o.y + d.y * r;
      const z = o.z + d.z * r;
      if (this.world.terrain.surfaceHit(x, y, z) || this.world.shellHit(x, y, z)) {
        dist = r;
        tank = null;
        break;
      }
    }
    this.aimPoint = (this.aimPoint ?? new THREE.Vector3()).set(
      o.x + d.x * dist,
      Math.max(0, o.y + d.y * dist),
      o.z + d.z * dist,
    );
    this.aimVerdict = null;
    if (tank && tankHit) {
      // Re-test from the gun's position: armor angle depends on where the shell comes from.
      const p = this.player;
      const m: [number, number, number] = [p.x, p.muzzleY(), p.z];
      const ap = this.aimPoint;
      const len = Math.hypot(ap.x - m[0], ap.y - m[1], ap.z - m[2]) || 1;
      const far: [number, number, number] = [
        m[0] + ((ap.x - m[0]) / len) * (len + 6),
        m[1] + ((ap.y - m[1]) / len) * (len + 6),
        m[2] + ((ap.z - m[2]) / len) * (len + 6),
      ];
      const gunHit = intersectTank(m, far, tank, tank.enemyType!, tank.def?.scale ?? 1) ?? tankHit;
      const shell =
        this.weapon === 'mg'
          ? MG_SHELL
          : {
              pen: PLAYER_SHELL.pen * (this.effects.has('ap') ? AP_PEN_MULT : 1),
              caliber: PLAYER_SHELL.caliber,
            };
      this.aimVerdict = previewShot(gunHit, shell, tank.enemyType!).verdict;
    }
  }

  /** Projects where the gun's shell would land onto the screen. */
  private updateGunMarker(): void {
    const p = this.player;
    if (!p.alive) {
      this.deps.hud.gun(null);
      return;
    }
    const cp = Math.cos(p.gunPitch);
    let x = p.x + forwardX(p.turretYaw) * p.mesh.barrelLength;
    let z = p.z + forwardZ(p.turretYaw) * p.mesh.barrelLength;
    let y = p.muzzleY();
    const vx = forwardX(p.turretYaw) * cp * SHELL_SPEED;
    const vz = forwardZ(p.turretYaw) * cp * SHELL_SPEED;
    let vy = Math.sin(p.gunPitch) * SHELL_SPEED;
    const h = 0.02;
    for (let i = 0; i < 120; i++) {
      x += vx * h;
      z += vz * h;
      vy -= SHELL_GRAVITY * h;
      y += vy * h;
      if (
        this.world.terrain.surfaceHit(x, y, z) ||
        this.world.shellHit(x, y, z) ||
        this.enemies.some((c) => (c.tank.x - x) ** 2 + (c.tank.z - z) ** 2 < 4)
      )
        break;
    }
    tmpV.set(x, Math.max(0, y), z).project(this.deps.camera);
    if (tmpV.z > 1) {
      this.deps.hud.gun(null);
      return;
    }
    // Aiming circle radius: the dispersion cone's angular size on screen.
    const cam = this.deps.camera;
    const radius = (this.dispersion / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2))) * innerHeight;
    this.deps.hud.gun(
      ((tmpV.x + 1) / 2) * innerWidth,
      ((1 - tmpV.y) / 2) * innerHeight,
      radius,
      this.aimVerdict,
    );
  }

  dispose(): void {
    this.city.dispose();
    this.particles.dispose();
    this.treads.dispose();
    this.scorches.dispose();
    this.craters.dispose();
    this.shells.dispose();
    this.player.dispose();
    for (const c of this.enemies) c.tank.dispose();
    for (const w of this.wrecks) w.tank.dispose();
    this.events.clear();
    this.deps.sound.silenceEngine();
  }
}

export const newSession = (score: ScoreKeeper): Session => ({ score });
