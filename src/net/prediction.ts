// The client's view of the race. Your own cart reacts at once, and every cart is
// shown at the same moment in time, so gaps look the same on every screen.
import { createCart, NO_INPUT, stepCart, type CartInput, type CartState } from '../sim/cart.ts';
import { wrapAngle, type Track } from '../sim/track.ts';
import type { Snapshot } from './protocol.ts';

/** Corrections larger than this jump instead of gliding, in metres. */
const SNAP_DISTANCE = 15;
/** How quickly corrections fade out, per second. */
const SMOOTHING = 9;
/** Furthest ahead to guess other riders, in ticks. */
const MAX_LEAD = 30;
const MAX_PENDING = 300;

const SMOOTHED = ['x', 'z', 'heading', 'cartHeading', 'tilt'] as const;
const ANGLES = new Set<string>(['heading', 'cartHeading']);
type Offset = Record<(typeof SMOOTHED)[number], number>;

export interface PredictedRider {
  slot: number;
  cart: CartState;
  previous: CartState;
  input: CartInput;
  /** What is still left to smooth away after a correction. */
  offset: Offset;
}

const noOffset = (): Offset => ({ x: 0, z: 0, heading: 0, cartHeading: 0, tilt: 0 });

export class Prediction {
  readonly riders = new Map<string, PredictedRider>();
  readonly selfId: string;
  protected readonly track: Track;
  /** Own inputs the server has not accounted for yet. */
  private pending: CartInput[] = [];
  private sent = 0;

  constructor(track: Track, selfId: string) {
    this.track = track;
    this.selfId = selfId;
  }

  /** Practice on your own, with no server. */
  static solo(track: Track): Prediction {
    const solo = new Prediction(track, 'solo');
    const cart = createCart(track);
    solo.add('solo', 0, cart, { ...NO_INPUT });
    return solo;
  }

  get self(): PredictedRider | undefined {
    return this.riders.get(this.selfId);
  }

  /** Advances one tick. Send the same input to the server. */
  tick(input: CartInput): void {
    this.sent++;
    this.pending.push(input);
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    for (const [id, rider] of this.riders) {
      rider.previous = { ...rider.cart };
      stepCart(rider.cart, id === this.selfId ? input : rider.input, this.track);
    }
  }

  /** Rebuilds the present from the server's older state. */
  receive(snapshot: Snapshot): void {
    for (const id of this.riders.keys()) if (!snapshot.has(id)) this.riders.delete(id);

    const unacknowledged = Math.max(0, this.sent - (snapshot.get(this.selfId)?.ack ?? 0));
    this.pending = unacknowledged ? this.pending.slice(-unacknowledged) : [];
    const lead = Math.min(this.pending.length, MAX_LEAD);

    for (const [id, { slot, input, cart }] of snapshot) {
      const now = { ...cart };
      if (id === this.selfId) for (const p of this.pending) stepCart(now, p, this.track);
      else for (let i = 0; i < lead; i++) stepCart(now, input, this.track);

      const rider = this.riders.get(id);
      if (!rider) {
        this.add(id, slot, now, input);
        continue;
      }
      rider.slot = slot;
      rider.input = input;
      const jump = Math.hypot(now.x - rider.cart.x, now.z - rider.cart.z) > SNAP_DISTANCE;
      if (jump) {
        rider.previous = { ...now };
        rider.offset = noOffset();
      } else {
        // Move the simulation to the truth, but keep drawing the cart where it was.
        for (const key of SMOOTHED) {
          const change = ANGLES.has(key) ? wrapAngle(now[key] - rider.cart[key]) : now[key] - rider.cart[key];
          rider.previous[key] += change;
          rider.offset[key] -= change;
        }
      }
      rider.cart = now;
    }
  }

  /** Call once per frame to fade out corrections. */
  smooth(dt: number): void {
    const keep = Math.exp(-SMOOTHING * dt);
    for (const { offset } of this.riders.values()) for (const key of SMOOTHED) offset[key] *= keep;
  }

  /** The state to draw, `t` (0..1) of the way from the previous tick to the current one. */
  view({ previous: a, cart: b, offset }: PredictedRider, t: number): CartState {
    const mix = (p: number, q: number) => p + (q - p) * t;
    const mixAngle = (p: number, q: number) => p + wrapAngle(q - p) * t;
    return {
      ...b,
      x: mix(a.x, b.x) + offset.x,
      z: mix(a.z, b.z) + offset.z,
      heading: mixAngle(a.heading, b.heading) + offset.heading,
      cartHeading: mixAngle(a.cartHeading, b.cartHeading) + offset.cartHeading,
      speed: mix(a.speed, b.speed),
      turn: mix(a.turn, b.turn),
      tilt: mix(a.tilt, b.tilt) + offset.tilt,
    };
  }

  protected add(id: string, slot: number, cart: CartState, input: CartInput): void {
    this.riders.set(id, { slot, cart, previous: { ...cart }, input, offset: noOffset() });
  }
}
