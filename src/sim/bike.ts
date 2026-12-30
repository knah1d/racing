// Pure bike simulation, advanced in fixed ticks. Client and server must run the
// same code, so keep rendering, wall-clock time and randomness out of here.
import { locate, wrapAngle, type Track } from './track.ts';

export const TICK_RATE = 60;
const DT = 1 / TICK_RATE;
const CHECKPOINTS = 8;

/** Handling knobs. Units are metres and seconds. */
export const TUNING = {
  topSpeed: 64,
  acceleration: 17,
  braking: 32,
  reverseSpeed: 5,
  coastDrag: 3,
  /** Speed lost while fully leaned over at top speed. */
  leanDrag: 7,
  /** Sideways grip: higher means tighter corners at speed. */
  grip: 25,
  maxTurnRate: 1.9,
  tightestRadius: 4,
  leanRate: 3.4,
  leanReturnRate: 5.5,
  grassSpeed: 17,
  grassDrag: 1.6,
};

export interface BikeInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1 (left) .. 1 (right) */
  steer: number;
  /** Put the bike back on the centre line this tick. */
  reset: boolean;
}

export const NO_INPUT: Readonly<BikeInput> = { throttle: 0, brake: 0, steer: 0, reset: false };

export interface BikeState {
  x: number;
  z: number;
  /** Radians; 0 faces +z and increasing turns left. */
  heading: number;
  speed: number;
  /** -1 (full left) .. 1 (full right) */
  lean: number;
  offRoad: boolean;
  /** 0 until the start line is first crossed. */
  lap: number;
  nextCheckpoint: number;
  lapTicks: number;
  lastLapTicks: number;
  bestLapTicks: number;
}

/** Places a bike on the starting grid; slot 0 is the front row. */
export function createBike(track: Track, slot = 0): BikeState {
  // Start just behind the line, so crossing it begins lap 1.
  const row = Math.floor(slot / 2);
  const start = track.samples[track.samples.length - 4 - row * 2];
  const right = slot % 2 ? -2 : 2;
  return {
    x: start.x - start.tz * right,
    z: start.z + start.tx * right,
    heading: Math.atan2(start.tx, start.tz),
    speed: 0,
    lean: 0,
    offRoad: false,
    lap: 0,
    nextCheckpoint: 0,
    lapTicks: 0,
    lastLapTicks: 0,
    bestLapTicks: 0,
  };
}

/** Puts a stuck bike back on the centre line, stationary and facing forwards. */
function resetToTrack(bike: BikeState, track: Track): void {
  const at = locate(track, bike.x, bike.z);
  bike.x = at.x;
  bike.z = at.z;
  bike.heading = Math.atan2(at.tx, at.tz);
  bike.speed = 0;
  bike.lean = 0;
}

export function stepBike(bike: BikeState, input: BikeInput, track: Track): void {
  const T = TUNING;
  if (input.reset) resetToTrack(bike, track);

  const leanChange = input.steer - bike.lean;
  const returning = input.steer * bike.lean < 0 || Math.abs(input.steer) < Math.abs(bike.lean);
  const leanStep = (returning ? T.leanReturnRate : T.leanRate) * DT;
  bike.lean += Math.min(leanStep, Math.max(-leanStep, leanChange));

  let v = bike.speed;
  if (input.brake > 0) {
    v = v > 0 ? Math.max(0, v - T.braking * input.brake * DT) : Math.max(-T.reverseSpeed, v - 6 * input.brake * DT);
  } else if (input.throttle > 0) {
    v += T.acceleration * input.throttle * (1 - (Math.max(0, v) / T.topSpeed) ** 2) * DT;
  } else {
    v -= Math.sign(v) * Math.min(Math.abs(v), T.coastDrag * DT);
  }
  if (v > 0) v = Math.max(0, v - T.leanDrag * bike.lean ** 2 * (v / T.topSpeed) * DT);
  if (bike.offRoad && v > T.grassSpeed) v -= (v - T.grassSpeed) * T.grassDrag * DT;

  const pace = Math.abs(v);
  const turnRate = Math.min(pace / T.tightestRadius, T.maxTurnRate, T.grip / Math.max(pace, 1));
  bike.heading = wrapAngle(bike.heading - bike.lean * turnRate * Math.sign(v) * DT);

  bike.x += Math.sin(bike.heading) * v * DT;
  bike.z += Math.cos(bike.heading) * v * DT;

  const at = locate(track, bike.x, bike.z);
  if (at.distance > track.wallDistance) {
    const outX = (bike.x - at.x) / at.distance;
    const outZ = (bike.z - at.z) / at.distance;
    bike.x = at.x + outX * track.wallDistance;
    bike.z = at.z + outZ * track.wallDistance;
    // Scrape along the barrier: lose speed by impact angle and swing parallel to it.
    const intoWall = (Math.sin(bike.heading) * outX + Math.cos(bike.heading) * outZ) * Math.sign(v);
    if (intoWall > 0) {
      const forwards = Math.sin(bike.heading) * at.tx + Math.cos(bike.heading) * at.tz >= 0 ? 1 : -1;
      const parallel = Math.atan2(at.tx * forwards, at.tz * forwards);
      bike.heading = wrapAngle(bike.heading + wrapAngle(parallel - bike.heading) * 8 * DT);
      v -= v * intoWall * 7 * DT;
    }
  }
  bike.speed = v;
  bike.offRoad = at.distance > track.halfWidth + 1;

  // Checkpoints must be reached in order, so laps cannot be cut or farmed.
  if (bike.lap > 0) bike.lapTicks++;
  if (Math.floor((at.along / track.length) * CHECKPOINTS) === bike.nextCheckpoint) {
    if (bike.nextCheckpoint === 0) {
      if (bike.lap > 0) {
        bike.lastLapTicks = bike.lapTicks;
        if (!bike.bestLapTicks || bike.lapTicks < bike.bestLapTicks) bike.bestLapTicks = bike.lapTicks;
      }
      bike.lap++;
      bike.lapTicks = 0;
    }
    bike.nextCheckpoint = (bike.nextCheckpoint + 1) % CHECKPOINTS;
  }
}
