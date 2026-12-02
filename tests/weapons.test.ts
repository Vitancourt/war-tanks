import { describe, expect, it } from 'vitest';
import { MACHINE_GUN } from '../src/config';
import { Overheat } from '../src/systems/weapons';

const dt = 1 / 60;

describe('machine-gun overheat', () => {
  it('fires at the configured rate', () => {
    const mg = new Overheat();
    let shots = 0;
    for (let t = 0; t < 1 - 1e-9; t += dt) {
      mg.update(dt, true);
      if (mg.trigger()) shots++;
    }
    expect(shots).toBeGreaterThanOrEqual(MACHINE_GUN.rate - 1);
    expect(shots).toBeLessThanOrEqual(MACHINE_GUN.rate + 1);
  });

  it('locks after sustained fire and recovers after the lockout', () => {
    const mg = new Overheat();
    let t = 0;
    while (mg.locked <= 0 && t < 10) {
      mg.update(dt, true);
      mg.trigger();
      t += dt;
    }
    expect(mg.locked).toBeGreaterThan(0);
    expect(t).toBeCloseTo(Math.ceil(1 / MACHINE_GUN.heatPerShot) / MACHINE_GUN.rate, 0);
    expect(mg.trigger()).toBe(false);
    for (let i = 0; i < 60 * MACHINE_GUN.overheatLock + 2; i++) mg.update(dt, true);
    expect(mg.ready).toBe(true);
    expect(mg.heat).toBeLessThan(0.05);
  });

  it('does not burst after an overheat lockout ends', () => {
    const mg = new Overheat();
    while (mg.locked <= 0) {
      mg.update(dt, true);
      mg.trigger();
    }
    while (mg.locked > 0) mg.update(dt, true);
    let shots = 0;
    for (let i = 0; i < 12; i++) {
      mg.update(dt, true);
      if (mg.trigger()) shots++;
    }
    expect(shots).toBeLessThanOrEqual(3);
  });

  it('cools down when not firing', () => {
    const mg = new Overheat();
    for (let i = 0; i < 5; i++) {
      mg.trigger();
      mg.update(1, true);
    }
    const hot = mg.heat;
    mg.update(0.5, false);
    expect(mg.heat).toBeCloseTo(hot - MACHINE_GUN.coolRate * 0.5);
  });
});
