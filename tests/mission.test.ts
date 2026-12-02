import { describe, expect, it } from 'vitest';
import { ARTILLERY, STEALTH } from '../src/config';
import { Rng } from '../src/core/rng';
import { Squad } from '../src/ai/squad';
import { Battery } from '../src/systems/artillery';
import { Mission, Reinforcements } from '../src/systems/mission';
import type { Tank } from '../src/entities/tank';

const tank = (x = 0, z = 0) => ({ x, z, alive: true }) as unknown as Tank;

describe('mission', () => {
  const make = () =>
    new Mission(
      [
        { tile: 1, kind: 'depot', x: 0, z: 0, destroyed: false },
        { tile: 2, kind: 'radio', x: 10, z: 0, destroyed: false },
      ],
      { x: 50, z: 50 },
    );
  it('requires every target before extraction', () => {
    const m = make();
    expect(m.canExtract(50, 50)).toBe(false);
    expect(m.destroy(1)?.kind).toBe('depot');
    expect(m.destroy(1)).toBeNull();
    expect(m.remaining).toBe(1);
    m.destroy(2);
    expect(m.complete).toBe(true);
    expect(m.canExtract(51, 49)).toBe(true);
    expect(m.canExtract(30, 30)).toBe(false);
  });
  it('lists standing targets by kind', () => {
    const m = make();
    expect(m.standing('radio')).toHaveLength(1);
    m.destroy(2);
    expect(m.standing('radio')).toHaveLength(0);
  });
});

describe('reinforcements', () => {
  it('arrive only while in contact and the command post stands, until the pool is empty', () => {
    const r = new Reinforcements(2, [5, 5], new Rng(1));
    expect(r.update(10, false, true)).toBe(false);
    expect(r.update(10, true, false)).toBe(false);
    expect(r.update(10, true, true)).toBe(true);
    expect(r.update(1, true, true)).toBe(false);
    expect(r.update(5, true, true)).toBe(true);
    expect(r.update(50, true, true)).toBe(false);
  });
  it('lose squads when fuel depots burn', () => {
    const r = new Reinforcements(2, [1, 1], new Rng(1));
    r.cut(1);
    expect(r.pool).toBe(1);
    r.cut(5);
    expect(r.pool).toBe(0);
  });
});

describe('artillery battery', () => {
  it('fires a barrage at a reported position, then reloads', () => {
    const b = new Battery(0, 0, new Rng(3));
    expect(b.update(20, null)).toBeNull();
    // Needs to range in on a new target first.
    expect(b.update(0.1, { x: 30, z: 0 })).toBeNull();
    expect(b.update(ARTILLERY.rangingTime - 1, { x: 30, z: 0 })).toBeNull();
    const barrage = b.update(1.1, { x: 30, z: 0 })!;
    expect(barrage).toHaveLength(ARTILLERY.shells);
    for (const s of barrage) {
      expect(Math.hypot(s.x - 30, s.z)).toBeLessThanOrEqual(ARTILLERY.spread);
      expect(s.t).toBeGreaterThanOrEqual(ARTILLERY.warning);
    }
    expect(b.update(1, { x: 30, z: 0 })).toBeNull();
    expect(b.update(ARTILLERY.interval[1], { x: 30, z: 0 })).not.toBeNull();
  });
  it('cannot reach targets out of range', () => {
    const b = new Battery(0, 0, new Rng(3));
    b.update(0.1, { x: ARTILLERY.range + 10, z: 0 });
    expect(b.update(ARTILLERY.rangingTime + 1, { x: ARTILLERY.range + 10, z: 0 })).toBeNull();
  });
});

describe('squads', () => {
  it('go from calm to engaged on a sighting, then search, then calm down', () => {
    const s = new Squad([tank()], { x: 0, z: 0 }, []);
    s.report({ x: 5, z: 5 }, 10);
    expect(s.alert).toBe('engaged');
    expect(s.inContact(11)).toBe(true);
    s.update(0.1, 10 + STEALTH.memory + 1);
    expect(s.alert).toBe('searching');
    s.update(0.1, 10 + STEALTH.searchTime + 1);
    expect(s.alert).toBe('calm');
    expect(s.lastKnown).toBeNull();
  });
  it('investigate noises without overriding a fresh sighting', () => {
    const s = new Squad([tank()], { x: 0, z: 0 }, []);
    s.hear({ x: 1, z: 1 }, 0);
    expect(s.alert).toBe('searching');
    s.report({ x: 2, z: 2 }, 1);
    s.hear({ x: 99, z: 99 }, 2);
    expect(s.lastKnown).toEqual({ x: 2, z: 2 });
  });
  it('regroup once after losing half their members', () => {
    const members = [tank(), tank(), tank(), tank()];
    const s = new Squad(members, { x: 0, z: 0 }, []);
    (members[0] as unknown as { alive: boolean }).alive = false;
    (members[1] as unknown as { alive: boolean }).alive = false;
    s.update(0.1, 0);
    expect(s.regroupFor).toBeGreaterThan(0);
    s.update(10, 1);
    expect(s.regroupFor).toBe(0);
    s.update(0.1, 2);
    expect(s.regroupFor).toBe(0);
  });
  it('garrisons are leashed to their post; patrols and reinforcements are not', () => {
    const g = new Squad([tank()], { x: 0, z: 0 }, [], 'garrison');
    const far = g.anchor({ x: 100, z: 0 });
    expect(Math.hypot(far.x, far.z)).toBeCloseTo(STEALTH.garrisonSearchLeash);
    g.report({ x: 100, z: 0 }, 0);
    const fighting = g.anchor({ x: 100, z: 0 });
    expect(Math.hypot(fighting.x, fighting.z)).toBeCloseTo(STEALTH.garrisonLeash);
    expect(g.anchor({ x: 10, z: 5 })).toEqual({ x: 10, z: 5 });
    const p = new Squad([tank()], { x: 0, z: 0 }, [], 'patrol');
    expect(p.anchor({ x: 100, z: 0 })).toEqual({ x: 100, z: 0 });
  });
  it('remember how vague second-hand information is and spread out accordingly', () => {
    const s = new Squad([tank(), tank()], { x: 0, z: 0 }, []);
    s.hear({ x: 30, z: 0 }, 0, 25);
    expect(s.uncertainty).toBe(25);
    const wide = Math.hypot(s.slot(s.members[1]).x, s.slot(s.members[1]).z);
    s.report({ x: 30, z: 0 }, 1);
    expect(s.uncertainty).toBe(0);
    expect(Math.hypot(s.slot(s.members[1]).x, s.slot(s.members[1]).z)).toBeLessThan(wide);
  });
  it('cycle patrol waypoints as the leader arrives', () => {
    const leader = tank(0, 0);
    const s = new Squad([leader], { x: 0, z: 0 }, [
      { x: 0, z: 0 },
      { x: 20, z: 0 },
    ]);
    expect(s.patrolTarget()).toEqual({ x: 20, z: 0 });
  });
});
