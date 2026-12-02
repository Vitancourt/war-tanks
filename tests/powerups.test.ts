import { describe, expect, it } from 'vitest';
import { ActiveEffects } from '../src/systems/powerups';
import { pickWeighted } from '../src/systems/spawner';
import { POWERUPS } from '../src/config';
import { Rng } from '../src/core/rng';

describe('power-up effects', () => {
  it('tracks timed effects and reports expiry', () => {
    const e = new ActiveEffects();
    e.activate('shield');
    expect(e.has('shield')).toBe(true);
    expect(e.update(5)).toEqual([]);
    expect(e.remaining('shield')).toBeCloseTo(5);
    expect(e.update(5.01)).toEqual(['shield']);
    expect(e.has('shield')).toBe(false);
  });
  it('refreshes duration when collected again', () => {
    const e = new ActiveEffects();
    e.activate('rapid');
    e.update(10);
    e.activate('rapid');
    expect(e.remaining('rapid')).toBe(POWERUPS.rapid.duration);
  });
  it('ignores instant power-ups', () => {
    const e = new ActiveEffects();
    e.activate('repair');
    e.activate('airstrike');
    expect(e.list()).toEqual([]);
  });
  it('picks every power-up kind by weight', () => {
    const rng = new Rng(5);
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) seen.add(pickWeighted(POWERUPS, rng));
    expect(seen.size).toBe(Object.keys(POWERUPS).length);
  });
});
