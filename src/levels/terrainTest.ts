import { LEVELS } from './index';
import type { LevelDef } from '../world/level';
import { generateTerrain } from '../world/terraingen';

const COLS = 96;
const ROWS = 64;

/**
 * Debug sandbox (open the game with ?terrain): the 96x64 heightmap with its river and bridge but no city yet,
 * a few enemy garrisons on the far bank. Temporary until the war-front generator (M3) lands.
 */
export function terrainTestLevel(): LevelDef {
  const rows = Array.from({ length: ROWS }, () => '.'.repeat(COLS).split(''));
  // Start 45 m west of the bridge so it is in view straight away.
  const { meta } = generateTerrain({ cols: COLS, rows: ROWS, tile: 5, seed: 3 });
  const pc = Math.floor((meta.deck.x0 - 45 + (COLS * 5) / 2) / 5);
  const pr = Math.floor((meta.bridgeZ + (ROWS * 5) / 2) / 5);
  rows[pr][pc] = 'P';
  rows[3][COLS - 4] = 'Z';
  rows[20][COLS - 14] = 'F';
  rows[22][COLS - 14] = 'G';
  rows[40][COLS - 20] = 'G';
  rows[8][COLS - 8] = 'E';
  return {
    ...LEVELS[0],
    name: 'Terrain Sandbox',
    briefing: 'Heightmap sandbox: drive across the hills, the river and the bridge.',
    map: rows.map((r) => r.join('')),
    seed: 3,
    terrain: { seed: 3 },
  };
}
