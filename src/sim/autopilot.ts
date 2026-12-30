// Test rider: lets the tests cover realistic laps without a person at the keys.
import { TUNING, type BikeInput, type BikeState } from './bike.ts';
import { locate, track, wrapAngle } from './track.ts';

/** Follows the centre line, braking for upcoming corners. */
export function autopilot(bike: BikeState): BikeInput {
  const { samples, spacing } = track;
  const here = Math.floor(locate(track, bike.x, bike.z).along / spacing);
  const ahead = (m: number) => samples[(here + Math.round(m / spacing)) % samples.length];
  const target = ahead(8 + bike.speed * 0.45);
  const error = wrapAngle(Math.atan2(target.x - bike.x, target.z - bike.z) - bike.heading);
  let allowed = TUNING.topSpeed;
  for (let m = 0; m < 90; m += spacing) {
    const corner = Math.sqrt((TUNING.grip * 0.75) / Math.max(Math.abs(ahead(m).curvature), 1e-4));
    allowed = Math.min(allowed, Math.sqrt(corner ** 2 + 2 * TUNING.braking * 0.6 * m));
  }
  return {
    throttle: bike.speed < allowed ? 1 : 0,
    brake: bike.speed > allowed + 1 ? 1 : 0,
    steer: Math.max(-1, Math.min(1, -error * 4)),
    reset: false,
  };
}
