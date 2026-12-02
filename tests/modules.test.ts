import { describe, expect, it } from 'vitest';
import { MODULES } from '../src/config';
import { Rng } from '../src/core/rng';
import { Ammo } from '../src/systems/ammo';
import { TankModules } from '../src/systems/modules';

describe('tank modules', () => {
  it('damages modules that match the armour face that was hit', () => {
    const rng = new Rng(2);
    const seen = { front: new Set<string>(), rear: new Set<string>() };
    for (let i = 0; i < 400; i++) {
      const m = new TankModules();
      const f = m.hit('front', rng);
      if (f) seen.front.add(f);
      const r = new TankModules().hit('rear', rng);
      if (r) seen.rear.add(r);
    }
    expect(seen.front.has('engine')).toBe(false);
    expect(seen.rear.has('turret')).toBe(false);
    expect(seen.rear.has('engine')).toBe(true);
  });
  it('applies penalties while damaged', () => {
    const m = new TankModules();
    m.damaged.tracks = true;
    m.damaged.engine = true;
    expect(m.speedMult).toBe(MODULES.trackSpeedMult);
    expect(m.canBoost).toBe(false);
    expect(m.turretMult).toBe(1);
  });
  it('repairs only while held and stationary, and resets if interrupted', () => {
    const m = new TankModules();
    m.damaged.turret = true;
    m.repair(MODULES.repairTime / 2, true, true);
    expect(m.repairProgress).toBeCloseTo(0.5);
    m.repair(0.1, true, false);
    expect(m.repairProgress).toBe(0);
    let done = false;
    for (let t = 0; t <= MODULES.repairTime + 0.1; t += 0.1) done = m.repair(0.1, true, true) || done;
    expect(done).toBe(true);
    expect(m.anyDamaged).toBe(false);
  });
});

describe('ammo', () => {
  it('consumes and refills up to capacity', () => {
    const a = new Ammo(2, 3);
    expect(a.useTorpedo()).toBe(true);
    expect(a.useTorpedo()).toBe(true);
    expect(a.useTorpedo()).toBe(false);
    expect(a.refill(5, 5)).toBe(true);
    expect(a.torpedoes).toBe(2);
    expect(a.bullets).toBe(3);
    expect(a.refill(1, 1)).toBe(false);
  });
});
