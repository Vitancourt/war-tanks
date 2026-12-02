import { Rng } from '../core/rng';
import type { District } from './level';

export interface MapGenParams {
  cols: number;
  rows: number;
  district: District;
  /** Target tiles to place: F depot, A artillery, R command post. */
  targets: ('F' | 'A' | 'R')[];
  /** Extra garrison squads that patrol away from the targets. */
  patrols: number;
  supplies: number;
  seed: number;
}

/**
 * Seeded city generator. Lays out a street grid of varied block sizes (with a ring road and the odd
 * avenue), fills blocks with buildings, parks or plazas by district, adds canals with bridges in the
 * docks, then places mission tiles: insertion (south), reinforcement gates (north), extraction (side),
 * targets on buildings facing a street, garrisons by the targets, patrols and supply crates.
 * Mission tiles stay ≥ 8 rows (40 m) from the insertion point.
 */
export function generateMap(p: MapGenParams): string[] {
  const rng = new Rng(p.seed * 7919 + 13);
  const { cols, rows } = p;
  const g: string[][] = Array.from({ length: rows }, () => Array(cols).fill('.'));

  // --- Street grid: 1-tile roads between blocks of 2–4 tiles; occasional 2-wide avenue.
  const lines = (n: number): boolean[] => {
    const road = Array(n).fill(false);
    road[0] = road[n - 1] = true;
    let i = 1;
    while (i < n - 1) {
      i += rng.int(2, 5);
      if (i >= n - 2) break;
      road[i] = true;
      if (rng.chance(0.15) && i + 1 < n - 2) road[++i] = true;
      i++;
    }
    return road;
  };
  const roadCol = lines(cols);
  const roadRow = lines(rows);

  // --- Blocks.
  const spans = (road: boolean[]): [number, number][] => {
    const out: [number, number][] = [];
    let start = -1;
    road.forEach((r, i) => {
      if (!r && start < 0) start = i;
      if (r && start >= 0) {
        out.push([start, i - 1]);
        start = -1;
      }
    });
    return out;
  };
  const tallChance = p.district === 'downtown' ? 0.35 : p.district === 'docks' ? 0.12 : 0.03;
  const parkChance = p.district === 'suburb' ? 0.2 : 0.1;
  for (const [r0, r1] of spans(roadRow))
    for (const [c0, c1] of spans(roadCol)) {
      const roll = rng.next();
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          if (roll < parkChance) g[r][c] = rng.chance(0.35) ? 'T' : 'g';
          else if (roll < parkChance + 0.08)
            g[r][c] = rng.chance(0.08) ? 'K' : '.'; // plaza
          else g[r][c] = rng.chance(tallChance) ? 'H' : rng.chance(0.06) ? 'T' : 'B';
        }
    }

  // --- Docks: two canals across the city with a bridge at every street crossing.
  if (p.district === 'docks') {
    const canalRows = roadRow.map((r, i) => (r && i > 3 && i < rows - 10 ? i : -1)).filter((i) => i >= 0);
    for (let k = 0; k < Math.min(2, canalRows.length); k++) {
      const r = canalRows[Math.floor(((k + 0.5) / 2) * canalRows.length)];
      for (let c = 0; c < cols; c++) if (!roadCol[c] || c === 0 || c === cols - 1) g[r][c] = 'W';
    }
  }

  // --- Street furniture: parked cars, cover, the odd tree.
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (g[r][c] !== '.' || !(roadRow[r] || roadCol[c])) continue;
      const roll = rng.next();
      if (roll < 0.05) g[r][c] = 'C';
      else if (roll < 0.065) g[r][c] = rng.chance(0.3) ? 'X' : 'K';
      else if (roll < 0.075) g[r][c] = 'T';
    }

  const isRoad = (r: number, c: number): boolean =>
    r >= 0 && c >= 0 && r < rows && c < cols && g[r][c] === '.';
  const street = (r: number, c: number): boolean => roadRow[r] || roadCol[c];
  const free = (r: number, c: number): boolean => isRoad(r, c) && street(r, c);
  const pick = <T>(xs: T[], what: string): T => {
    if (xs.length === 0) throw new Error(`mapgen: no room for ${what} (seed ${p.seed})`);
    return rng.pick(xs);
  };
  const all: [number, number][] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) all.push([r, c]);

  // --- Insertion on the southern ring road, gates on the northern one.
  const insertionRow = rows - 1;
  const insertionCol = pick(
    all
      .filter(([r, c]) => r === insertionRow && free(r, c) && Math.abs(c - cols / 2) < cols / 4)
      .map(([, c]) => c),
    'insertion',
  );
  g[insertionRow][insertionCol] = 'P';
  // Clear a little space around the insertion point.
  for (let c = insertionCol - 1; c <= insertionCol + 1; c++)
    if (c >= 0 && c < cols && 'CKXT'.includes(g[insertionRow - 1][c])) g[insertionRow - 1][c] = '.';
  for (const frac of [0.15, 0.5, 0.85]) {
    const c = pick(
      all
        .filter(([r, cc]) => r === 0 && free(0, cc) && Math.abs(cc - frac * cols) < cols / 8)
        .map(([, cc]) => cc),
      'gate',
    );
    g[0][c] = 'E';
  }
  const maxRow = insertionRow - 8;

  // --- Extraction on the east or west ring road, in the enemy-held north.
  const side = rng.chance(0.5) ? cols - 1 : 0;
  const zRow = pick(
    all.filter(([r, c]) => c === side && r >= 3 && r <= rows / 3 && free(r, c)).map(([r]) => r),
    'extraction',
  );
  g[zRow][side] = 'Z';

  // --- Targets on buildings facing a street, spread apart.
  const placed: [number, number][] = [];
  const far = (r: number, c: number, from: [number, number][], d: number): boolean =>
    from.every(([a, b]) => Math.abs(a - r) + Math.abs(b - c) > d);
  const faces = (r: number, c: number): boolean =>
    [
      [r + 1, c],
      [r - 1, c],
      [r, c + 1],
      [r, c - 1],
    ].some(([a, b]) => free(a, b));
  for (const t of p.targets) {
    const cand = all.filter(
      ([r, c]) => r >= 2 && r <= maxRow && 'BH'.includes(g[r][c]) && faces(r, c) && far(r, c, placed, 8),
    );
    const [r, c] = pick(
      cand.length
        ? cand
        : all.filter(([r, c]) => r >= 2 && r <= maxRow && 'BH'.includes(g[r][c]) && faces(r, c)),
      'target',
    );
    g[r][c] = t;
    placed.push([r, c]);
  }

  // --- Garrisons beside each target, patrols elsewhere in the north.
  const squads: [number, number][] = [];
  for (const [r, c] of placed) {
    const cand = all.filter(
      ([a, b]) =>
        a <= maxRow &&
        free(a, b) &&
        Math.abs(a - r) + Math.abs(b - c) >= 2 &&
        Math.abs(a - r) <= 3 &&
        Math.abs(b - c) <= 3,
    );
    const [a, b] = pick(cand, 'garrison');
    g[a][b] = 'G';
    squads.push([a, b]);
  }
  for (let i = 0; i < p.patrols; i++) {
    const cand = all.filter(([a, b]) => a >= 2 && a <= maxRow && free(a, b) && far(a, b, squads, 6));
    const [a, b] = pick(
      cand.length ? cand : all.filter(([a, b]) => a >= 2 && a <= maxRow && free(a, b)),
      'patrol',
    );
    g[a][b] = 'G';
    squads.push([a, b]);
  }

  // --- Supply crates between the insertion point and the targets.
  const crates: [number, number][] = [];
  for (let i = 0; i < p.supplies; i++) {
    const cand = all.filter(
      ([a, b]) =>
        a >= rows / 3 && a <= rows - 3 && free(a, b) && far(a, b, squads, 4) && far(a, b, crates, 6),
    );
    const [a, b] = pick(cand, 'supply');
    g[a][b] = 'S';
    crates.push([a, b]);
  }

  return g.map((row) => row.join(''));
}
