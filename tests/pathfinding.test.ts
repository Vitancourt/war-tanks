import { describe, expect, it } from 'vitest';
import { findPath } from '../src/ai/pathfinding';

function grid(rows: string[]) {
  const cols = rows[0].length;
  const cells = rows.join('');
  const cost = (t: number) => (cells[t] === '#' ? Infinity : cells[t] === 'b' ? 20 : 1);
  return { cols, rows: rows.length, cost, at: (c: number, r: number) => r * cols + c };
}

describe('A*', () => {
  it('finds a straight path', () => {
    const g = grid(['.....']);
    expect(findPath(g.cols, g.rows, g.cost, g.at(0, 0), g.at(4, 0))).toEqual([1, 2, 3, 4]);
  });
  it('routes around walls', () => {
    const g = grid(['.#...', '.#.#.', '...#.']);
    const p = findPath(g.cols, g.rows, g.cost, g.at(0, 0), g.at(4, 0))!;
    expect(p).not.toBeNull();
    expect(p.every((t) => g.cost(t) === 1)).toBe(true);
    expect(p[p.length - 1]).toBe(g.at(4, 0));
  });
  it('returns null when blocked', () => {
    const g = grid(['.#.', '.#.', '.#.']);
    expect(findPath(g.cols, g.rows, g.cost, g.at(0, 0), g.at(2, 0))).toBeNull();
  });
  it('does not cut corners', () => {
    const g = grid(['.#', '..']);
    const p = findPath(g.cols, g.rows, g.cost, g.at(0, 0), g.at(1, 1))!;
    expect(p).toEqual([g.at(0, 1), g.at(1, 1)]);
  });
  it('prefers a detour over a costly breach, but breaches when it is the only way', () => {
    const detour = grid(['..b..', '.....']);
    const p = findPath(detour.cols, detour.rows, detour.cost, detour.at(0, 0), detour.at(4, 0))!;
    expect(p).not.toContain(detour.at(2, 0));
    const forced = grid(['..b..', '##.##'.replace('.', '#')]);
    const q = findPath(forced.cols, forced.rows, forced.cost, forced.at(0, 0), forced.at(4, 0))!;
    expect(q).toContain(forced.at(2, 0));
  });
  it('can always enter the goal tile', () => {
    const g = grid(['..#']);
    expect(findPath(g.cols, g.rows, g.cost, g.at(0, 0), g.at(2, 0))).toEqual([1, 2]);
  });
});
