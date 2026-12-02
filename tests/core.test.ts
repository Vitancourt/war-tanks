import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../src/core/loop';
import { EventBus } from '../src/core/events';
import { Rng } from '../src/core/rng';
import { approachAngle, wrapAngle, yawTo, forwardX, forwardZ } from '../src/core/math';

describe('FixedStepper', () => {
  it('runs whole steps and returns the remainder as alpha', () => {
    const s = new FixedStepper(0.1);
    let n = 0;
    const alpha = s.advance(0.25, () => n++);
    expect(n).toBe(2);
    expect(alpha).toBeCloseTo(0.5);
  });
  it('accumulates across frames', () => {
    const s = new FixedStepper(0.1);
    let n = 0;
    s.advance(0.06, () => n++);
    s.advance(0.06, () => n++);
    expect(n).toBe(1);
  });
  it('caps catch-up steps after a long stall', () => {
    const s = new FixedStepper(1 / 60, 5);
    let n = 0;
    s.advance(10, () => n++);
    expect(n).toBe(5);
    n = 0;
    s.advance(0, () => n++);
    expect(n).toBeLessThanOrEqual(1);
  });
});

describe('EventBus', () => {
  it('delivers and unsubscribes', () => {
    const bus = new EventBus<{ ping: number }>();
    const got: number[] = [];
    const off = bus.on('ping', (v) => got.push(v));
    bus.emit('ping', 1);
    off();
    bus.emit('ping', 2);
    expect(got).toEqual([1]);
  });
});

describe('Rng', () => {
  it('is deterministic per seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
  });
});

describe('angles', () => {
  it('wraps to [-pi, pi)', () => {
    expect(Math.abs(wrapAngle(3 * Math.PI))).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI / 2 - 2 * Math.PI)).toBeCloseTo(-Math.PI / 2);
  });
  it('approaches the short way round', () => {
    expect(approachAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.05)).toBeCloseTo(Math.PI - 0.05);
  });
  it('yawTo and forward vectors agree', () => {
    for (const [dx, dz] of [
      [1, 0],
      [0, 1],
      [-1, -1],
    ]) {
      const y = yawTo(dx, dz);
      const len = Math.hypot(dx, dz);
      expect(forwardX(y)).toBeCloseTo(dx / len);
      expect(forwardZ(y)).toBeCloseTo(dz / len);
    }
  });
});
