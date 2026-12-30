// The client's view of the race. Your own bike reacts at once, and every bike is
// shown at the same moment in time, so gaps look the same on every screen.
import { createBike, stepBike, type BikeInput, type BikeState } from '../sim/bike.ts';
import { wrapAngle, type Track } from '../sim/track.ts';
import type { Snapshot } from './protocol.ts';

/** Corrections larger than this jump instead of gliding, in metres. */
const SNAP_DISTANCE = 15;
/** How quickly corrections fade out, per second. */
const SMOOTHING = 9;
/** Furthest ahead to guess other riders, in ticks. */
const MAX_LEAD = 30;
const MAX_PENDING = 300;

const SMOOTHED = ['x', 'z', 'heading', 'lean'] as const;
type Offset = Record<(typeof SMOOTHED)[number], number>;

export interface PredictedRider {
  slot: number;
  bike: BikeState;
  previous: BikeState;
  input: BikeInput;
  /** What is still left to smooth away after a correction. */
  offset: Offset;
}

const noOffset = (): Offset => ({ x: 0, z: 0, heading: 0, lean: 0 });

export class Prediction {
  readonly riders = new Map<string, PredictedRider>();
  readonly selfId: string;
  private readonly track: Track;
  /** Own inputs the server has not accounted for yet. */
  private pending: BikeInput[] = [];
  private sent = 0;

  constructor(track: Track, selfId: string) {
    this.track = track;
    this.selfId = selfId;
  }

  /** Practice on your own, with no server. */
  static solo(track: Track): Prediction {
    const solo = new Prediction(track, 'solo');
    const bike = createBike(track);
    solo.add('solo', 0, bike, { throttle: 0, brake: 0, steer: 0, reset: false });
    return solo;
  }

  get self(): PredictedRider | undefined {
    return this.riders.get(this.selfId);
  }

  /** Advances one tick. Send the same input to the server. */
  tick(input: BikeInput): void {
    this.sent++;
    this.pending.push(input);
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    for (const [id, rider] of this.riders) {
      rider.previous = { ...rider.bike };
      stepBike(rider.bike, id === this.selfId ? input : rider.input, this.track);
    }
  }

  /** Rebuilds the present from the server's older state. */
  receive(snapshot: Snapshot): void {
    for (const id of this.riders.keys()) if (!snapshot.has(id)) this.riders.delete(id);

    const unacknowledged = Math.max(0, this.sent - (snapshot.get(this.selfId)?.ack ?? 0));
    this.pending = unacknowledged ? this.pending.slice(-unacknowledged) : [];
    const lead = Math.min(this.pending.length, MAX_LEAD);

    for (const [id, { slot, input, bike }] of snapshot) {
      const now = { ...bike };
      if (id === this.selfId) for (const p of this.pending) stepBike(now, p, this.track);
      else for (let i = 0; i < lead; i++) stepBike(now, input, this.track);

      const rider = this.riders.get(id);
      if (!rider) {
        this.add(id, slot, now, input);
        continue;
      }
      rider.slot = slot;
      rider.input = input;
      const jump = Math.hypot(now.x - rider.bike.x, now.z - rider.bike.z) > SNAP_DISTANCE;
      if (jump) {
        rider.previous = { ...now };
        rider.offset = noOffset();
      } else {
        // Move the simulation to the truth, but keep drawing the bike where it was.
        for (const key of SMOOTHED) {
          const change = key === 'heading' ? wrapAngle(now[key] - rider.bike[key]) : now[key] - rider.bike[key];
          rider.previous[key] += change;
          rider.offset[key] -= change;
        }
      }
      rider.bike = now;
    }
  }

  /** Call once per frame to fade out corrections. */
  smooth(dt: number): void {
    const keep = Math.exp(-SMOOTHING * dt);
    for (const { offset } of this.riders.values()) for (const key of SMOOTHED) offset[key] *= keep;
  }

  /** The state to draw, `t` (0..1) of the way from the previous tick to the current one. */
  view({ previous: a, bike: b, offset }: PredictedRider, t: number): BikeState {
    const mix = (p: number, q: number) => p + (q - p) * t;
    return {
      ...b,
      x: mix(a.x, b.x) + offset.x,
      z: mix(a.z, b.z) + offset.z,
      heading: a.heading + wrapAngle(b.heading - a.heading) * t + offset.heading,
      speed: mix(a.speed, b.speed),
      lean: mix(a.lean, b.lean) + offset.lean,
    };
  }

  private add(id: string, slot: number, bike: BikeState, input: BikeInput): void {
    this.riders.set(id, { slot, bike, previous: { ...bike }, input, offset: noOffset() });
  }
}
