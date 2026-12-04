import type { EnemyType, ObjectiveKind } from '../config';

/**
 * Level tile legend (each tile is TILE metres square):
 *  .  road / pavement       g  grass (park)
 *  B  building (size by rng) H  tall building
 *  T  tree                   C  car
 *  K  concrete barrier       X  steel wall
 *  W  water / canal
 *  P  player insertion       Z  extraction zone
 *  F  fuel depot (target)    A  artillery battery (target)    R  command post (target)
 *  G  enemy garrison squad   E  enemy reinforcement entry     S  supply crate
 */
export type TimeOfDay = 'dawn' | 'noon' | 'dusk' | 'night';
export type District = 'suburb' | 'downtown' | 'docks';
export type PropKind = 'building' | 'tree' | 'car' | 'barrier' | 'steel' | 'water' | ObjectiveKind;

export const OBJECTIVE_TILES: Record<string, ObjectiveKind> = { F: 'depot', A: 'artillery', R: 'radio' };

export interface LevelDef {
  name: string;
  briefing: string;
  map: string[];
  /** Enemy type weights for squads. */
  mix: Partial<Record<EnemyType, number>>;
  /** Tanks per squad, inclusive range. */
  squadSize: [number, number];
  /** Reinforcement squads a standing command post can call in. */
  reinforcements: number;
  timeOfDay: TimeOfDay;
  district: District;
  /** 0 (easy) … 1 (hard). Scales AI reaction time and aim error. */
  difficulty: number;
  seed: number;
  ammo?: { torpedoes: number; bullets: number };
  /** Heightmap generation params; absent on legacy flat maps. Filled in by the terrain generator (M1). */
  terrain?: { seed: number };
  /** Structured war-front data (bridge rect, squad routes, fires, craters); absent on legacy maps. */
  meta?: Record<string, unknown>;
}

export interface TileSpec {
  col: number;
  row: number;
  ch: string;
}

export interface ParsedLevel {
  def: LevelDef;
  cols: number;
  rows: number;
  tiles: string[][];
  playerSpawn: TileSpec;
  extraction: TileSpec;
  objectives: TileSpec[];
  garrisons: TileSpec[];
  enemyGates: TileSpec[];
  supplies: TileSpec[];
}

export const LEGEND = new Set([
  '.',
  'g',
  'B',
  'H',
  'T',
  'C',
  'K',
  'X',
  'W',
  'P',
  'Z',
  'F',
  'A',
  'R',
  'G',
  'E',
  'S',
]);

export class LevelError extends Error {}

export function parseLevel(def: LevelDef): ParsedLevel {
  const rows = def.map.length;
  if (rows === 0) throw new LevelError(`${def.name}: empty map`);
  const cols = def.map[0].length;
  const tiles: string[][] = [];
  const found: Record<string, TileSpec[]> = {};

  def.map.forEach((line, row) => {
    if (line.length !== cols)
      throw new LevelError(`${def.name}: row ${row} has ${line.length} columns, expected ${cols}`);
    const out: string[] = [];
    for (let col = 0; col < cols; col++) {
      const ch = line[col];
      if (!LEGEND.has(ch)) throw new LevelError(`${def.name}: unknown tile '${ch}' at ${col},${row}`);
      (found[ch] ??= []).push({ col, row, ch });
      out.push(ch);
    }
    tiles.push(out);
  });

  const one = (ch: string, what: string): TileSpec => {
    const list = found[ch] ?? [];
    if (list.length === 0) throw new LevelError(`${def.name}: missing ${what} '${ch}'`);
    if (list.length > 1) throw new LevelError(`${def.name}: multiple ${what}s`);
    return list[0];
  };
  const playerSpawn = one('P', 'player insertion');
  const extraction = one('Z', 'extraction zone');
  const objectives = Object.keys(OBJECTIVE_TILES).flatMap((ch) => found[ch] ?? []);
  if (objectives.length === 0) throw new LevelError(`${def.name}: no targets (F, A or R)`);
  const garrisons = found['G'] ?? [];
  if (garrisons.length === 0) throw new LevelError(`${def.name}: no garrison 'G'`);
  if (def.squadSize[0] < 1 || def.squadSize[1] < def.squadSize[0])
    throw new LevelError(`${def.name}: bad squad size`);
  if (Object.values(def.mix).every((w) => !w)) throw new LevelError(`${def.name}: empty enemy mix`);

  return {
    def,
    cols,
    rows,
    tiles,
    playerSpawn,
    extraction,
    objectives,
    garrisons,
    enemyGates: found['E'] ?? [],
    supplies: found['S'] ?? [],
  };
}
