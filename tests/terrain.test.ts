import { describe, expect, it } from 'vitest';
import { flatTerrain } from '../src/world/terrain';

describe('flatTerrain', () => {
  const t = flatTerrain();
  it('is level, dry and unblocked everywhere', () => {
    expect(t.heightAt(12, -40)).toBe(0);
    expect(t.groundY(-200, 90)).toBe(0);
    expect(t.normalAt(1, 2, [0, 0, 0])).toEqual([0, 1, 0]);
    expect(t.slopeAt(3, 4)).toBe(0);
    expect(t.gradientAt(3, 4, [9, 9])).toEqual([0, 0]);
    expect(t.isWater(0, 0)).toBe(false);
    expect(t.blocked(0, 0, 2)).toBe(false);
  });
  it('matches the legacy y <= 0 ground test', () => {
    expect(t.surfaceHit(0, 0, 0)).toBe(true);
    expect(t.surfaceHit(0, 0.5, 0)).toBe(false);
  });
  it('raycast finds the ground plane', () => {
    expect(t.raycast(0, 10, 0, 0, -1, 0, 20)).toBeCloseTo(10);
    expect(t.raycast(0, 10, 0, 0, -1, 0, 5)).toBeNull();
    expect(t.raycast(0, 10, 0, 1, 0, 0, 100)).toBeNull();
  });
});
