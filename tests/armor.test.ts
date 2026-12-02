import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import {
  ARMOR_PROFILES,
  intersectTank,
  previewShot,
  resolveShot,
  type TankPose,
  type Vec3,
} from '../src/systems/armor';
import { tankDims } from '../src/entities/tankShapes';

const pose: TankPose = { x: 0, z: 0, yaw: 0, turretYaw: 0 };
const AP = { pen: 145, caliber: 88 };

/** A shot travelling along `dir` that passes through (x, y, z) of a tank at the origin facing -Z. */
const shot = (x: number, y: number, z: number, dir: Vec3): [Vec3, Vec3] => [
  [x - dir[0] * 30, y - dir[1] * 30, z - dir[2] * 30],
  [x + dir[0] * 30, y + dir[1] * 30, z + dir[2] * 30],
];

describe('armor zones', () => {
  const d = tankDims('heavy', 1.25);
  const front: Vec3 = [0, 0, 1]; // travelling +Z: hits the front (which faces -Z)
  it('identifies upper and lower front plates', () => {
    const upper = intersectTank(...shot(0, d.hull.y1 - 0.1, 0, front), pose, 'heavy', 1.25)!;
    expect(upper.zone).toBe('upperFront');
    const lower = intersectTank(...shot(0, d.hull.y0 + 0.1, 0, front), pose, 'heavy', 1.25)!;
    expect(lower.zone).toBe('lowerFront');
  });
  it('identifies sides, rear, tracks, turret face, mantlet and cupola', () => {
    const z = (zone: string, p: [Vec3, Vec3]) =>
      expect(intersectTank(...p, pose, 'heavy', 1.25)?.zone).toBe(zone);
    z('side', shot(0, d.hull.y1 - 0.1, 0, [1, 0, 0]));
    z('rear', shot(0, d.hull.y1 - 0.2, 0, [0, 0, -1]));
    z('tracks', shot(0, 0.4, 0, [1, 0, 0]));
    z('mantlet', shot(0, d.turret.y0 + 0.2, 0, front));
    z('turretFront', shot(d.turret.halfW * 0.8, d.turret.y0 + 0.3, 0, front));
    z('cupola', shot(d.cupola.x, d.turret.y1 - 0.1, 0, front));
    z('engineDeck', shot(0, 0, d.hull.halfL * 0.5, [0, -1, 0]));
  });
  it('rotates with hull and turret', () => {
    // Hull turned 90° left: a shot travelling +Z now hits its side.
    const side = intersectTank(
      ...shot(0, 1.3, 0, [0, 0, 1]),
      { ...pose, yaw: Math.PI / 2, turretYaw: Math.PI / 2 },
      'brawler',
    )!;
    expect(side.zone).toBe('side');
    // Turret traversed to face +Z while the hull faces -Z: a shot from +Z hits the turret front.
    const dd = tankDims('brawler');
    const tf = intersectTank(
      ...shot(0, dd.turret.y0 + 0.2, 0, [0, 0, -1]),
      { ...pose, turretYaw: Math.PI },
      'brawler',
    )!;
    expect(tf.zone).toBe('mantlet');
  });
  it('misses when the shot passes above', () => {
    expect(intersectTank(...shot(0, 9, 0, [0, 0, 1]), pose, 'brawler')).toBeNull();
  });
});

describe('penetration', () => {
  const rng = () => new Rng(11);
  it('the heavy glacis stops the player gun head-on, the lower plate does not', () => {
    const d = tankDims('heavy', 1.25);
    const ufp = intersectTank(...shot(0, d.hull.y1 - 0.1, 0, [0, 0, 1]), pose, 'heavy', 1.25)!;
    expect(previewShot(ufp, AP, 'heavy').verdict).toBe('noPen');
    const lfp = intersectTank(...shot(0, d.hull.y0 + 0.1, 0, [0, 0, 1]), pose, 'heavy', 1.25)!;
    expect(previewShot(lfp, AP, 'heavy').verdict).toBe('pen');
    expect(resolveShot(lfp, AP, 'heavy', rng()).result).toBe('pen');
  });
  it('effective thickness grows with angle and very flat hits ricochet', () => {
    const d = tankDims('brawler');
    const y = d.hull.y1 - 0.2;
    const x = d.hull.halfW; // aim at a point on the right side plate (normal +X)
    const at = (a: number) =>
      intersectTank(...shot(x, y, 0, [-Math.cos(a), 0, Math.sin(a)]), pose, 'brawler')!;
    const square = at(0);
    const angled = at(1);
    expect(angled.zone).toBe('side');
    expect(previewShot(angled, AP, 'brawler').effective).toBeGreaterThan(
      previewShot(square, AP, 'brawler').effective,
    );
    const graze = at(1.33);
    expect(graze.zone).toBe('side');
    expect(resolveShot(graze, AP, 'brawler', rng()).result).toBe('ricochet');
  });
  it('a big enough caliber overmatches thin plates and cannot ricochet', () => {
    const d = tankDims('scout', 0.8);
    const graze = intersectTank(
      ...shot(d.hull.halfW, d.hull.y1 - 0.05, 0, [-Math.cos(1.33), 0, Math.sin(1.33)]),
      pose,
      'scout',
      0.8,
    )!;
    expect(graze.zone).toBe('side');
    expect(ARMOR_PROFILES.scout.plates.side * 3).toBeLessThan(AP.caliber);
    expect(resolveShot(graze, AP, 'scout', rng()).result).not.toBe('ricochet');
  });
  it('a machine gun cannot penetrate frontal armor', () => {
    const d = tankDims('brawler');
    const ufp = intersectTank(...shot(0, d.hull.y1 - 0.1, 0, [0, 0, 1]), pose, 'brawler')!;
    expect(previewShot(ufp, { pen: 20, caliber: 7.62 }, 'brawler').verdict).toBe('noPen');
  });
  it('tracks absorb shots that cannot get through to the hull, often de-tracking', () => {
    const t = intersectTank(...shot(0, 0.4, 0, [1, 0, 0]), pose, 'heavy', 1.25)!;
    let tracked = 0;
    for (let i = 0; i < 200; i++) {
      const r = resolveShot(t, { pen: 70, caliber: 57 }, 'heavy', new Rng(i));
      expect(r.result).toBe('tracks');
      if (r.crit === 'tracks') tracked++;
    }
    expect(tracked).toBeGreaterThan(80);
  });
  it('penetration rolls vary ±25% around the nominal value', () => {
    const d = tankDims('brawler');
    const side = intersectTank(...shot(0, d.hull.y1 - 0.2, 0, [1, 0, 0]), pose, 'brawler')!;
    // Choose a shell whose nominal pen equals the effective thickness: about half should penetrate.
    const eff = previewShot(side, AP, 'brawler').effective;
    let pens = 0;
    for (let i = 0; i < 400; i++)
      if (resolveShot(side, { pen: eff, caliber: 10 }, 'brawler', new Rng(i)).result === 'pen') pens++;
    expect(pens / 400).toBeGreaterThan(0.35);
    expect(pens / 400).toBeLessThan(0.65);
  });
});
