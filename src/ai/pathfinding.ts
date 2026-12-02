/** Binary min-heap keyed by number. */
class MinHeap {
  private items: number[] = [];
  private keys: number[] = [];
  get size(): number {
    return this.items.length;
  }
  push(item: number, key: number): void {
    this.items.push(item);
    this.keys.push(key);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop()!;
    const lastKey = this.keys.pop()!;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && this.keys[l] < this.keys[m]) m = l;
        if (r < this.items.length && this.keys[r] < this.keys[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.items[a], this.items[b]] = [this.items[b], this.items[a]];
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
  }
}

/** Cost of entering a tile; Infinity = impassable. Values above 1 are slow/breachable. */
export type CostFn = (tile: number) => number;

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
] as const;

/**
 * A* over a cols×rows tile grid with 8-way movement. Diagonals may not cut corners past
 * tiles costlier than `cornerLimit`. The goal tile itself is always enterable (e.g. the bunker).
 * Returns the tile path from start (exclusive) to goal (inclusive), or null.
 */
export function findPath(
  cols: number,
  rows: number,
  cost: CostFn,
  start: number,
  goal: number,
  cornerLimit = 2,
): number[] | null {
  if (start === goal) return [];
  const n = cols * rows;
  const g = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const gc = goal % cols;
  const gr = (goal / cols) | 0;
  const h = (t: number): number => {
    const dx = Math.abs((t % cols) - gc);
    const dz = Math.abs(((t / cols) | 0) - gr);
    return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz);
  };
  const open = new MinHeap();
  g[start] = 0;
  open.push(start, h(start));

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) {
      const path: number[] = [];
      for (let t = goal; t !== start; t = from[t]) path.push(t);
      return path.reverse();
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cc = cur % cols;
    const cr = (cur / cols) | 0;
    for (const [dx, dz, len] of DIRS) {
      const nc = cc + dx;
      const nr = cr + dz;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const nt = nr * cols + nc;
      if (closed[nt]) continue;
      const c = nt === goal ? 1 : cost(nt);
      if (!isFinite(c)) continue;
      if (dx !== 0 && dz !== 0) {
        if (cost(cr * cols + nc) > cornerLimit || cost(nr * cols + cc) > cornerLimit) continue;
      }
      const ng = g[cur] + len * c;
      if (ng < g[nt]) {
        g[nt] = ng;
        from[nt] = cur;
        open.push(nt, ng + h(nt));
      }
    }
  }
  return null;
}
