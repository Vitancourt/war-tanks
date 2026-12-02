import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../src/config';
import { decide, type Perception } from '../src/ai/brain';
import { ballisticPitch, leadTarget } from '../src/ai/aim';

const base: Perception = {
  spotted: false,
  squadAlert: 'calm',
  distToPlayer: 100,
  lostFor: 0,
  hpRatio: 1,
  timeInState: 0,
  hasRetreated: false,
  arrived: false,
  regrouping: false,
};

describe('AI state machine', () => {
  it('patrols until the squad is alerted, then searches', () => {
    expect(decide('patrol', ENEMIES.brawler, base)).toBe('patrol');
    expect(decide('patrol', ENEMIES.brawler, { ...base, squadAlert: 'searching' })).toBe('search');
  });
  it('engages as soon as it spots the player itself', () => {
    expect(decide('patrol', ENEMIES.brawler, { ...base, spotted: true, distToPlayer: 30 })).toBe('engage');
  });
  it('searching scouts only engage up close, hunters from far away', () => {
    const seen = { ...base, squadAlert: 'engaged' as const, spotted: true, distToPlayer: 60 };
    expect(decide('search', ENEMIES.scout, seen)).toBe('search');
    expect(decide('search', ENEMIES.hunter, seen)).toBe('engage');
  });
  it('returns to patrol when the squad calms down', () => {
    expect(decide('search', ENEMIES.brawler, base)).toBe('patrol');
  });
  it('brawlers retreat at low HP or when the squad regroups; heavies never do', () => {
    const hurt = { ...base, spotted: true, distToPlayer: 20, hpRatio: 0.2, squadAlert: 'engaged' as const };
    expect(decide('engage', ENEMIES.brawler, hurt)).toBe('retreat');
    expect(decide('engage', ENEMIES.heavy, hurt)).toBe('engage');
    expect(decide('engage', ENEMIES.brawler, { ...hurt, hasRetreated: true })).toBe('engage');
    expect(
      decide('engage', ENEMIES.hunter, { ...base, spotted: true, distToPlayer: 40, regrouping: true }),
    ).toBe('retreat');
  });
  it('flanks after a stalemate', () => {
    expect(
      decide('engage', ENEMIES.brawler, { ...base, spotted: true, distToPlayer: 20, timeInState: 9 }),
    ).toBe('flank');
  });
  it('falls back to searching after losing sight', () => {
    expect(decide('engage', ENEMIES.brawler, { ...base, squadAlert: 'engaged', lostFor: 3 })).toBe('search');
  });
  it('finishes a retreat once out of sight', () => {
    expect(decide('retreat', ENEMIES.brawler, { ...base, squadAlert: 'searching', arrived: true })).toBe(
      'search',
    );
  });
});

describe('aiming', () => {
  it('aims directly at a stationary target', () => {
    const r = leadTarget(0, 0, 0, -40, 0, 0);
    expect(r.x).toBeCloseTo(0);
    expect(r.z).toBeCloseTo(-40);
    expect(r.t).toBeCloseTo(0.5);
  });
  it('leads a crossing target', () => {
    const r = leadTarget(0, 0, 0, -80, 10, 0);
    expect(r.x).toBeGreaterThan(9);
    expect(Math.hypot(r.x, r.z) / 80).toBeCloseTo(r.t, 3);
  });
  it('needs more elevation for longer shots', () => {
    expect(ballisticPitch(100)).toBeGreaterThan(ballisticPitch(30));
    expect(ballisticPitch(30)).toBeGreaterThan(0);
  });
});
