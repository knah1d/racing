// The client's view of the race. Your own cart reacts at once, and every cart is
// shown at the same moment in time, so gaps look the same on every screen.
import { createCart, NO_INPUT, type CartInput, type CartState } from '../sim/cart.ts';
import type { Ghost } from '../sim/ghost.ts';
import { Heat, LAPS, raceStep, raceTogether } from '../sim/heat.ts';
import { withMud } from '../sim/mud.ts';
import { ROADS, wrapAngle, type Track } from '../sim/track.ts';
import { friendsTrack } from './line.ts';
import type { Snapshot } from './protocol.ts';

/** Corrections larger than this jump instead of gliding, in metres. */
const SNAP_DISTANCE = 15;
/** How quickly corrections fade out, per second. */
const SMOOTHING = 9;
/** Furthest ahead to guess other riders, in ticks. */
const MAX_LEAD = 30;
const MAX_PENDING = 300;

/** For friends who gave no name: the paint of each grid slot. */
const PAINT_NAMES = ['লাল গাড়ি', 'নীল গাড়ি', 'হলুদ গাড়ি', 'সবুজ গাড়ি', 'বেগুনি গাড়ি', 'কমলা গাড়ি', 'আকাশি গাড়ি', 'গোলাপি গাড়ি', 'খয়েরি গাড়ি', 'সাদা গাড়ি'];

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
  heat: Heat;
  /** What the server last said; null when there is no server, or not yet. */
  latest: Snapshot | null = null;
  /** The road of this race, with its mud. */
  track: Track;
  /** A lap from before that drives along. */
  ghost: Ghost | null = null;
  /** Own inputs the server has not accounted for yet. */
  private pending: CartInput[] = [];
  private sent = 0;

  constructor(track: Track, selfId: string) {
    this.track = track;
    this.selfId = selfId;
    this.heat = new Heat(track, this.riders, LAPS[1]);
  }

  /** Your cart on the start line, to look at until the server answers. */
  static waiting(road: number, kind = 0, mud = 0, ghost: Ghost | null = null): Prediction {
    const { track } = ROADS[road];
    const waiting = new Prediction(withMud(track, mud), 'waiting');
    waiting.ghost = ghost;
    // The same green cart that races the computer.
    waiting.add('waiting', 3, createCart(track, 0, kind), { ...NO_INPUT });
    return waiting;
  }

  /** What to call everybody. */
  get names(): ReadonlyMap<string, string> {
    return new Map([...this.riders].map(([id, { slot }]) => [
      id,
      id === this.selfId ? 'তুমি' : this.latest?.riders.get(id)?.name || PAINT_NAMES[slot],
    ]));
  }

  /** False while still waiting for others to come. */
  get running(): boolean {
    return this.latest?.running ?? false;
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
      raceStep(rider.cart, id === this.selfId ? input : rider.input, this.heat.clock, this.track, this.heat.laps);
    }
    raceTogether(this.track, [...this.riders.values()].map(({ cart }) => cart), this.heat.clock, this.heat.laps);
    if (this.running) this.heat.tick(this.riders);
  }

  /** Rebuilds the present from the server's older state. */
  receive(snapshot: Snapshot): void {
    const { clock, riders } = snapshot;
    const newRound = snapshot.round !== this.latest?.round;
    this.latest = snapshot;
    if (newRound) this.track = friendsTrack(snapshot.road, snapshot.mud, snapshot.places);
    // Back on the grid everybody stands where the server says, without gliding there.
    for (const id of this.riders.keys()) if (newRound || !riders.has(id)) this.riders.delete(id);

    const unacknowledged = Math.max(0, this.sent - (riders.get(this.selfId)?.ack ?? 0));
    this.pending = unacknowledged ? this.pending.slice(-unacknowledged) : [];
    const lead = Math.min(this.pending.length, MAX_LEAD);

    // All together, tick by tick, because they push each other.
    const present = new Map([...riders].map(([id, { cart }]) => [id, { ...cart }]));
    this.pending.forEach((own, i) => {
      for (const [id, cart] of present) {
        if (id === this.selfId) raceStep(cart, own, clock + i, this.track, snapshot.laps);
        else if (i < lead) raceStep(cart, riders.get(id)!.input, clock + i, this.track, snapshot.laps);
      }
      if (i < lead) raceTogether(this.track, present.values(), clock + i, snapshot.laps);
    });

    for (const [id, { slot, input }] of riders) {
      const now = present.get(id)!;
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

    if (newRound) this.heat = new Heat(this.track, this.riders, snapshot.laps);
    // The clock runs ahead like your own cart does, so everybody's start signal comes
    // just early enough for their input to reach the server on time.
    const finished = new Map([...riders].filter(([, r]) => r.finish).map(([id, r]) => [id, r.finish]));
    this.heat.sync(clock + (snapshot.running ? this.pending.length : 0), finished);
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
