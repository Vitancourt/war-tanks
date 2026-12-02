import type { TankStats } from '../config';
import { approach, forwardX, forwardZ, wrapAngle } from '../core/math';

export interface KinState {
  x: number;
  z: number;
  yaw: number;
  speed: number;
}

export interface DriveInput {
  /** -1 reverse … 1 forward */
  throttle: number;
  /** -1 right … 1 left (positive yaw turns left) */
  steer: number;
  /** Optional override, e.g. boost. */
  maxSpeed?: number;
  /** Module damage: scales hull turn rate and acceleration. */
  turnMult?: number;
  accelMult?: number;
}

/** Arcade tank kinematics: accel/decel curves, hull rotation, no lateral slip. */
export function stepKinematics(s: KinState, input: DriveInput, stats: TankStats, dt: number): KinState {
  const top = input.maxSpeed ?? stats.maxSpeed;
  const target = input.throttle > 0 ? input.throttle * top : input.throttle * stats.reverseSpeed;
  const braking = target === 0 || Math.sign(target) !== Math.sign(s.speed);
  const rate = braking ? stats.decel : stats.accel * (input.accelMult ?? 1);
  const speed = approach(s.speed, target, rate * dt);
  // Turning slows slightly at full speed; reverse steering is inverted like a real vehicle.
  const yaw = wrapAngle(s.yaw + input.steer * stats.turnRate * (input.turnMult ?? 1) * dt);
  return {
    x: s.x + forwardX(yaw) * speed * dt,
    z: s.z + forwardZ(yaw) * speed * dt,
    yaw,
    speed,
  };
}
