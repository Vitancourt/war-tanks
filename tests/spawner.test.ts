import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { pickEnemyType, squadComposition } from '../src/systems/spawner';

describe('squad composition', () => {
  it('only uses types from the mix', () => {
    const rng = new Rng(4);
    for (let i = 0; i < 200; i++)
      expect(['brawler', 'heavy']).toContain(pickEnemyType({ brawler: 1, heavy: 2 }, rng));
  });
  it('produces the requested size and puts a scout in front of larger squads', () => {
    const rng = new Rng(8);
    const squad = squadComposition(4, { scout: 1, brawler: 3 }, rng);
    expect(squad).toHaveLength(4);
    expect(squad[0]).toBe('scout');
    expect(squadComposition(2, { brawler: 1 }, rng)).toEqual(['brawler', 'brawler']);
  });
});
