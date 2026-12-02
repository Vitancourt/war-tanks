import { describe, expect, it } from 'vitest';
import { circleVsAabb, circleVsCircle, segmentSphere } from '../src/systems/collision';

const box = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };

describe('circle vs AABB', () => {
  it('returns null when apart', () => {
    expect(circleVsAabb(3, 0, 1, box)).toBeNull();
  });
  it('pushes out along the contact normal', () => {
    const p = circleVsAabb(1.5, 0, 1, box)!;
    expect(p.x).toBeCloseTo(0.5);
    expect(p.z).toBeCloseTo(0);
  });
  it('handles a centre inside the box', () => {
    const p = circleVsAabb(0.9, 0, 0.5, box)!;
    expect(0.9 + p.x).toBeGreaterThanOrEqual(1.5 - 1e-9);
  });
});

describe('circle vs circle', () => {
  it('splits the overlap', () => {
    const p = circleVsCircle(0, 0, 1, 1.5, 0, 1)!;
    expect(p.x).toBeCloseTo(-0.25);
  });
});

describe('segment vs sphere', () => {
  it('finds the entry time', () => {
    expect(segmentSphere([-5, 0, 0], [5, 0, 0], [0, 0, 0], 1)).toBeCloseTo(0.4);
  });
  it('misses when passing beside', () => {
    expect(segmentSphere([-5, 2, 0], [5, 2, 0], [0, 0, 0], 1)).toBeNull();
  });
});
