import { describe, expect, it } from 'vitest';
import { OBJECTIVES, SCORING } from '../src/config';
import { ScoreKeeper } from '../src/systems/scoring';

describe('scoring', () => {
  it('awards kill points with a rear-kill multiplier', () => {
    const s = new ScoreKeeper();
    expect(s.kill('brawler', false)).toBe(200);
    expect(s.kill('brawler', true)).toBe(300);
    expect(s.total).toBe(500);
    expect(s.levelKills).toBe(2);
  });
  it('tracks objective points separately', () => {
    const s = new ScoreKeeper();
    s.objective('depot');
    s.objective('radio');
    expect(s.levelObjectivePoints).toBe(OBJECTIVES.depot.points + OBJECTIVES.radio.points);
    expect(s.total).toBe(s.levelObjectivePoints);
    s.startLevel();
    expect(s.levelObjectivePoints).toBe(0);
  });
  it('rewards hull, stealth and speed at extraction', () => {
    const s = new ScoreKeeper();
    const ghost = s.levelBonus(80, 0, SCORING.parTime - 100);
    expect(ghost).toEqual({
      hull: 800,
      stealth: SCORING.stealthBonus,
      time: 500,
      total: 800 + SCORING.stealthBonus + 500,
    });
    const loud = s.levelBonus(10, 99, SCORING.parTime + 50);
    expect(loud.stealth).toBe(0);
    expect(loud.time).toBe(0);
  });
});
