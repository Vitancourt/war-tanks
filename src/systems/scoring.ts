import { ENEMIES, SCORING, OBJECTIVES, type EnemyType, type ObjectiveKind } from '../config';

export interface LevelBonus {
  hull: number;
  stealth: number;
  time: number;
  total: number;
}

export class ScoreKeeper {
  total = 0;
  levelKills = 0;
  levelPoints = 0;
  levelObjectivePoints = 0;

  startLevel(): void {
    this.levelKills = 0;
    this.levelPoints = 0;
    this.levelObjectivePoints = 0;
  }

  private add(points: number): number {
    this.total = Math.max(0, this.total + points);
    this.levelPoints += points;
    return points;
  }

  kill(type: EnemyType, rear: boolean): number {
    this.levelKills++;
    const base = ENEMIES[type].points;
    return this.add(Math.round(rear ? base * SCORING.rearKillMult : base));
  }

  prop(): number {
    return this.add(SCORING.propBonus);
  }

  objective(kind: ObjectiveKind): number {
    this.levelObjectivePoints += OBJECTIVES[kind].points;
    return this.add(OBJECTIVES[kind].points);
  }

  /** @param timesSpotted number of times any squad went from unaware to engaged */
  levelBonus(hull: number, timesSpotted: number, seconds: number): LevelBonus {
    const h = Math.round(Math.max(0, hull) * SCORING.hullBonusPerPoint);
    const stealth = Math.max(0, SCORING.stealthBonus - timesSpotted * SCORING.stealthPenaltyPerSpot);
    const time = Math.round(Math.max(0, SCORING.parTime - seconds) * SCORING.timeBonusPerSecond);
    const total = h + stealth + time;
    this.add(total);
    return { hull: h, stealth, time, total };
  }
}
