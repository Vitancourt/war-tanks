import { describe, expect, it } from 'vitest';
import { STEALTH } from '../src/config';
import { Detection, engineHeard, inViewCone, visibility, type Exposure } from '../src/systems/stealth';

const e: Exposure = { distance: 40, speedRatio: 1, inFoliage: false, night: false, firing: false };

describe('stealth', () => {
  it('is invisible beyond view range and more visible up close', () => {
    expect(visibility({ ...e, distance: STEALTH.viewRange + 1 })).toBe(0);
    expect(visibility({ ...e, distance: 10 })).toBeGreaterThan(visibility({ ...e, distance: 70 }));
  });
  it('rewards staying still, foliage and darkness; firing gives you away', () => {
    const moving = visibility(e);
    expect(visibility({ ...e, speedRatio: 0 })).toBeLessThan(moving);
    expect(visibility({ ...e, inFoliage: true })).toBeLessThan(moving * 0.5);
    expect(visibility({ ...e, night: true })).toBeLessThan(moving);
    expect(visibility({ ...e, speedRatio: 0, inFoliage: true, firing: true })).toBeGreaterThan(moving);
  });
  it('builds detection over time and decays it out of sight', () => {
    const d = new Detection();
    d.update(0.2, true, 1);
    expect(d.spotted).toBe(false);
    for (let i = 0; i < 10; i++) d.update(0.2, true, 1);
    expect(d.spotted).toBe(true);
    for (let i = 0; i < 40; i++) d.update(0.2, false, 0);
    expect(d.level).toBe(0);
  });
  it('a hidden, still player in foliage is never spotted at medium range', () => {
    const d = new Detection();
    const v = visibility({ ...e, distance: 50, speedRatio: 0, inFoliage: true });
    for (let i = 0; i < 300; i++) d.update(0.2, true, v);
    expect(d.spotted).toBe(false);
  });
  it('hears engines only nearby and only when moving', () => {
    expect(engineHeard(10, 1)).toBe(true);
    expect(engineHeard(10, 0)).toBe(false);
    expect(engineHeard(STEALTH.hearRange + 1, 1)).toBe(false);
  });
  it('limits calm observers to a view cone', () => {
    expect(inViewCone(0, 0.5, 1)).toBe(true);
    expect(inViewCone(0, Math.PI, 1)).toBe(false);
    expect(inViewCone(3, -3, 0.5)).toBe(true); // wraps around ±π
  });
});
