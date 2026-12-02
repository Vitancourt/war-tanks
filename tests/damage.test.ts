import { describe, expect, it } from 'vitest';
import { PLAYER_STATS } from '../src/config';
import { applyArmor, armorFacing, splashDamage } from '../src/systems/damage';

describe('armor facing', () => {
  // Hull yaw 0 faces -Z.
  it('detects front, side and rear hits', () => {
    expect(armorFacing(0, 0, -1)).toBe('front');
    expect(armorFacing(0, 1, 0)).toBe('side');
    expect(armorFacing(0, 0, 1)).toBe('rear');
  });
  it('rotates with the hull', () => {
    expect(armorFacing(Math.PI, 0, 1)).toBe('front');
  });
  it('applies multipliers: rear hits do more than front hits', () => {
    const front = applyArmor(40, PLAYER_STATS.armor, 'front');
    const rear = applyArmor(40, PLAYER_STATS.armor, 'rear');
    expect(front).toBe(40 * PLAYER_STATS.armor.front);
    expect(rear).toBe(40 * PLAYER_STATS.armor.rear);
    expect(rear).toBeGreaterThan(front);
  });
});

describe('splash falloff', () => {
  it('is full at the centre, half at the edge, zero outside', () => {
    expect(splashDamage(20, 4, 0)).toBe(20);
    expect(splashDamage(20, 4, 3.999)).toBeCloseTo(10, 1);
    expect(splashDamage(20, 4, 4)).toBe(0);
  });
});
