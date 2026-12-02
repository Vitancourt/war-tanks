import { DEG } from './core/math';

export const TILE = 5; // metres per level tile
export const SHELL_SPEED = 80;
export const SHELL_GRAVITY = 4.9;
export const TANK_RADIUS = 1.8;

export interface ArmorTable {
  front: number;
  side: number;
  rear: number;
}

export interface TankStats {
  maxSpeed: number;
  reverseSpeed: number;
  accel: number;
  decel: number;
  turnRate: number;
  turretRate: number;
  reload: number;
  hp: number;
  damage: number;
  armor: ArmorTable;
}

export const PLAYER_STATS: TankStats = {
  maxSpeed: 12,
  reverseSpeed: 6,
  accel: 12,
  decel: 16,
  turnRate: 90 * DEG,
  turretRate: 180 * DEG,
  reload: 0.8,
  hp: 160,
  damage: 50,
  armor: { front: 0.6, side: 1, rear: 1.4 },
};

/** Player's secondary weapon (right mouse): fast, light, overheats; cannot damage structures. */
export const MACHINE_GUN = {
  rate: 12,
  damage: 4,
  speed: 220,
  spread: 0.012,
  life: 0.6,
  heatPerShot: 0.055,
  coolRate: 0.45,
  overheatLock: 2,
};

/** Player's main weapon (left mouse): explosive torpedo round with splash damage. */
export const TORPEDO = { splashRadius: 3.5, splashDamage: 15 };
export const BOOST = { speed: 18, duration: 1.5, cooldown: 6 };
export const ELEVATION = { min: -5 * DEG, max: 15 * DEG };
/** Brief invulnerability at insertion so the first frames are never lethal. */
export const INSERTION_SHIELD = 2.5;

export type EnemyType = 'scout' | 'brawler' | 'heavy' | 'hunter';

/** Player main gun (AP-HE "torpedo") and coaxial machine gun: penetration and caliber in mm. */
export const PLAYER_SHELL = { pen: 145, caliber: 88 };
export const MG_SHELL = { pen: 20, caliber: 7.62 };
/** AP Shells power-up penetration multiplier. */
export const AP_PEN_MULT = 1.3;

/** Gun handling, World of Tanks style: dispersion (radians) and aim time. */
export const GUNNERY = {
  /** Fully aimed dispersion (≈0.32 m at 100 m). */
  base: 0.0032,
  /** Added at full speed / full hull turn rate / full turret traverse rate. */
  moving: 0.014,
  hullTurn: 0.01,
  turretTurn: 0.008,
  /** Bloom after firing. */
  afterShot: 0.012,
  /** Seconds for the circle to shrink by a factor of e. */
  aimTime: 1.6,
  /** Gun depression / elevation limits. */
  minElevation: (-8 * Math.PI) / 180,
  maxElevation: (20 * Math.PI) / 180,
};

export interface EnemyDef extends TankStats {
  name: string;
  points: number;
  /** Max distance at which the enemy chooses to engage the player. */
  engageRange: number;
  /** Spotting skill: multiplies how fast this tank detects the player. */
  sight: number;
  /** Gun penetration and caliber (mm). */
  pen: number;
  caliber: number;
  canRetreat: boolean;
  canFlank: boolean;
  /** Extra A* cost for routing through destructible blockers. */
  breachCost: number;
  /** Base aim error (radians) before difficulty scaling. */
  aimError: number;
  color: number;
  scale: number;
}

const enemyBase = { accel: 10, decel: 14, reverseSpeed: 5, turretRate: 120 * DEG } as const;

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  scout: {
    ...enemyBase,
    name: 'Scout',
    hp: 35,
    maxSpeed: 16,
    turnRate: 150 * DEG,
    reload: 2.2,
    damage: 10,
    armor: { front: 1, side: 1, rear: 1 },
    points: 100,
    engageRange: 18,
    sight: 1.6,
    pen: 70,
    caliber: 57,
    canRetreat: false,
    canFlank: false,
    breachCost: 14,
    aimError: 4 * DEG,
    color: 0xa85a4a,
    scale: 0.8,
  },
  brawler: {
    ...enemyBase,
    name: 'Brawler',
    hp: 70,
    maxSpeed: 10,
    turnRate: 90 * DEG,
    reload: 2.0,
    damage: 15,
    armor: { front: 1, side: 1, rear: 1.5 },
    points: 200,
    engageRange: 45,
    sight: 1,
    pen: 110,
    caliber: 75,
    canRetreat: true,
    canFlank: true,
    breachCost: 10,
    aimError: 3 * DEG,
    color: 0x8a3b35,
    scale: 1,
  },
  heavy: {
    ...enemyBase,
    name: 'Heavy',
    hp: 140,
    maxSpeed: 6,
    turnRate: 55 * DEG,
    turretRate: 80 * DEG,
    reload: 3.0,
    damage: 26,
    armor: { front: 0.5, side: 1, rear: 1.5 },
    points: 300,
    engageRange: 40,
    sight: 0.7,
    pen: 160,
    caliber: 105,
    canRetreat: false,
    canFlank: false,
    breachCost: 2.5,
    aimError: 2.5 * DEG,
    color: 0x4a4a50,
    scale: 1.25,
  },
  hunter: {
    ...enemyBase,
    name: 'Hunter',
    hp: 70,
    maxSpeed: 9,
    turnRate: 100 * DEG,
    reload: 3.0,
    damage: 22,
    armor: { front: 0.9, side: 1, rear: 1.5 },
    points: 400,
    engageRange: 75,
    sight: 1.25,
    pen: 175,
    caliber: 90,
    canRetreat: true,
    canFlank: true,
    breachCost: 12,
    aimError: 1.2 * DEG,
    color: 0x6b2f45,
    scale: 1,
  },
};

export const BONUS_CARRIER_CHANCE = 0.25;

export type PowerUpKind = 'repair' | 'ammo' | 'shield' | 'rapid' | 'ap' | 'airstrike';

export interface PowerUpDef {
  name: string;
  duration: number; // 0 = instant
  color: number;
  weight: number;
  icon: string;
}

export const POWERUPS: Record<PowerUpKind, PowerUpDef> = {
  repair: { name: 'Repair Kit', duration: 0, color: 0x5ee07a, weight: 3, icon: '✚' },
  ammo: { name: 'Ammo Cache', duration: 0, color: 0x8fd3ff, weight: 3, icon: '▮' },
  shield: { name: 'Shield', duration: 10, color: 0x6fc8ff, weight: 2, icon: '◈' },
  rapid: { name: 'Rapid Fire', duration: 12, color: 0xffb347, weight: 2, icon: '»' },
  ap: { name: 'AP Shells', duration: 15, color: 0xff6262, weight: 2, icon: '▲' },
  airstrike: { name: 'Airstrike', duration: 0, color: 0xf5e663, weight: 1, icon: '✈' },
};

export const POWERUP_LIFETIME = 15;
export const AIRSTRIKE_DAMAGE = 50;
export const REPAIR_AMOUNT = 50;
/** Ammo cache power-up contents. */
export const AMMO_CACHE = { torpedoes: 6, bullets: 120 };
export const AP_DAMAGE_MULT = 1.5;

export const CAR_EXPLOSION = { fuse: 1.2, damage: 25, radius: 4 };

/** Hits (one shell = one hit, AP shell = two) a prop takes before destruction. */
export const PROP_HITS = {
  buildingSmall: 3,
  buildingMedium: 5,
  buildingTall: 8,
  tree: 1,
  car: 1,
  barrier: 3,
  steel: 2, // only AP shells can damage steel
  objective: 4,
} as const;

export const SCORING = {
  rearKillMult: 1.5,
  propBonus: 10,
  hullBonusPerPoint: 10,
  /** Awarded when the player was never spotted; reduced per spotting. */
  stealthBonus: 1500,
  stealthPenaltyPerSpot: 150,
  parTime: 360,
  timeBonusPerSecond: 5,
};

// ---------------------------------------------------------------- behind enemy lines

/** Default ammunition load-out (levels may override). */
export const AMMO = { torpedoes: 20, bullets: 400 };
/** Supply crate contents. */
export const SUPPLY = { torpedoes: 8, bullets: 160, hull: 20 };

export const STEALTH = {
  /** Maximum distance at which enemies can visually acquire the player. */
  viewRange: 70,
  /** Half-angle of a calm tank's view cone (alert tanks see all around). */
  calmViewHalfAngle: (70 * Math.PI) / 180,
  /** Engine noise radius at full speed; scales with speed. */
  hearRange: 32,
  /** Gunfire is heard by squads within these ranges. Hearing gives a direction, not an exact fix. */
  torpedoNoise: 55,
  mgNoise: 35,
  /** Position error when hearing a sound, as a fraction of the distance (clamped). */
  hearingError: 0.35,
  hearingErrorMin: 6,
  hearingErrorMax: 30,
  /** Detection gained per second at visibility 1. */
  detectRate: 0.75,
  decayRate: 0.3,
  /** Standing trees within this distance hide the player. */
  foliageRadius: 4,
  /** Seconds a squad keeps hunting the last known position after losing sight. */
  memory: 7,
  /** Seconds before a searching squad gives up and resumes patrol. */
  searchTime: 20,
  /** Squads within this range hear a contact report directly. */
  shoutRange: 30,
  /** A standing command post dispatches the nearest free patrol after this delay. */
  radioDelay: 5,
  /** Minimum seconds between patrol dispatches by the command post (no cascades). */
  dispatchCooldown: 25,
  /** Garrisons never stray further than this from the post they guard (while fighting / searching). */
  garrisonLeash: 40,
  garrisonSearchLeash: 25,
  /** Reinforcements only arrive at a gate at least this far from the player and out of sight. */
  reinforcementMinDistance: 50,
};

export type ModuleName = 'tracks' | 'turret' | 'engine' | 'ammo';

export const MODULES = {
  /** Chance a damaging hit also damages a module. */
  chancePerHit: 0.35,
  repairTime: 4,
  trackSpeedMult: 0.55,
  trackTurnMult: 0.6,
  turretMult: 0.4,
  engineAccelMult: 0.6,
  /** Reload multiplier with a damaged ammo rack. */
  ammoReloadMult: 1.5,
  /** Enemy tanks knocked off their tracks are immobile for this long. */
  detrackTime: 4,
  /** Fires burn for this long, dealing damage each second. */
  fireTime: 6,
  fireDamage: 3,
  /** Chance an enemy's ammo rack detonates when penetrated there. */
  ammoDetonation: 0.25,
  /** Seconds a crew stays shaken after a cupola hit (slower aiming / reactions). */
  crewShock: 10,
};

export type ObjectiveKind = 'depot' | 'artillery' | 'radio';

export const OBJECTIVES: Record<ObjectiveKind, { name: string; points: number; icon: string }> = {
  depot: { name: 'Fuel depot', points: 1000, icon: '⛽' },
  artillery: { name: 'Artillery battery', points: 1500, icon: '✸' },
  radio: { name: 'Command post', points: 1500, icon: '📡' },
};
/** Machine-gun rounds that add up to one torpedo hit on a target (they never damage structures). */
export const MG_ROUNDS_PER_TARGET_HIT = 40;
/** Fuel depot secondary explosion. */
export const DEPOT_BLAST = { damage: 70, radius: 10 };

export const ARTILLERY = {
  interval: [12, 17] as [number, number],
  /** Seconds between the warning marker appearing and the first impact. */
  warning: 2.8,
  shells: 3,
  spread: 7,
  damage: 32,
  radius: 6,
  /** Seconds a battery needs to range in after it first receives a target. */
  rangingTime: 10,
  range: 240,
  /** How recent a sighting must be for the battery to fire on it. */
  freshness: 3,
};

export const PERF = {
  low: { shadows: false, shadowSize: 0, particles: 500, bloom: false, grade: false, renderScale: 0.75 },
  medium: { shadows: true, shadowSize: 1024, particles: 1200, bloom: false, grade: true, renderScale: 1 },
  high: { shadows: true, shadowSize: 2048, particles: 2000, bloom: true, grade: true, renderScale: 1 },
} as const;

export type Quality = keyof typeof PERF;
