import { describe, expect, it } from 'vitest';
import { PLAYER_STATS } from '../src/config';
import { stepKinematics, type KinState } from '../src/entities/kinematics';

const rest: KinState = { x: 0, z: 0, yaw: 0, speed: 0 };
const run = (s: KinState, throttle: number, steer: number, secs: number, maxSpeed?: number): KinState => {
  for (let t = 0; t < secs; t += 1 / 60)
    s = stepKinematics(s, { throttle, steer, maxSpeed }, PLAYER_STATS, 1 / 60);
  return s;
};

describe('tank kinematics', () => {
  it('accelerates up to max speed and no further', () => {
    const s = run(rest, 1, 0, 3);
    expect(s.speed).toBeCloseTo(PLAYER_STATS.maxSpeed);
    expect(s.z).toBeLessThan(0); // yaw 0 drives toward -Z
  });
  it('limits reverse speed', () => {
    expect(run(rest, -1, 0, 3).speed).toBeCloseTo(-PLAYER_STATS.reverseSpeed);
  });
  it('decelerates to a stop without throttle', () => {
    const moving = run(rest, 1, 0, 2);
    expect(run(moving, 0, 0, 2).speed).toBe(0);
  });
  it('turns at the configured hull rate', () => {
    const s = run(rest, 0, 1, 0.5);
    expect(s.yaw).toBeCloseTo(PLAYER_STATS.turnRate * 0.5, 1);
  });
  it('respects a boost speed override', () => {
    expect(run(rest, 1, 0, 3, 18).speed).toBeCloseTo(18);
  });
});
