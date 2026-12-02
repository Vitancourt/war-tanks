import type { EnemyDef } from '../config';
import type { SquadAlert } from './squad';

export type AiState = 'patrol' | 'search' | 'engage' | 'flank' | 'retreat';

export interface Perception {
  /** This tank has detected the player and has line of sight now. */
  spotted: boolean;
  squadAlert: SquadAlert;
  distToPlayer: number;
  /** Seconds since this tank last saw the player. */
  lostFor: number;
  hpRatio: number;
  timeInState: number;
  /** True once this tank has already retreated (retreat happens once per life). */
  hasRetreated: boolean;
  /** Reached the current flank/retreat destination. */
  arrived: boolean;
  /** The squad is falling back after losses. */
  regrouping: boolean;
}

export const STALEMATE_TIME = 8;
export const RETREAT_HP = 0.3;
export const LOSE_TRACK_TIME = 2.5;

/** Pure state-transition function for enemy tanks. */
export function decide(state: AiState, def: EnemyDef, p: Perception): AiState {
  const mayRetreat = def.canRetreat && !p.hasRetreated;
  switch (state) {
    case 'patrol':
      if (p.spotted) return 'engage';
      if (p.squadAlert !== 'calm') return 'search';
      return 'patrol';
    case 'search':
      if (p.spotted && p.distToPlayer <= def.engageRange * 1.25) return 'engage';
      if (p.regrouping && mayRetreat) return 'retreat';
      if (p.squadAlert === 'calm') return 'patrol';
      return 'search';
    case 'engage':
      if (mayRetreat && (p.hpRatio < RETREAT_HP || p.regrouping)) return 'retreat';
      if (!p.spotted && p.lostFor > LOSE_TRACK_TIME) return 'search';
      if (p.spotted && p.distToPlayer > def.engageRange * 1.4) return 'search';
      if (def.canFlank && p.timeInState > STALEMATE_TIME) return 'flank';
      return 'engage';
    case 'flank':
      if (p.arrived || p.timeInState > 7) return p.spotted ? 'engage' : 'search';
      return 'flank';
    case 'retreat':
      if ((p.arrived && !p.spotted) || p.timeInState > 8) return 'search';
      return 'retreat';
  }
}
