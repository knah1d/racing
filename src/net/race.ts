// The authoritative race. No sockets or timers here, so tests can run it in
// simulated time; room.ts connects it to real players.
import { createCart, NO_INPUT, stepCart, TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import type { Track } from '../sim/track.ts';
import { MAX_RIDERS, unpackInput, type Snapshot } from './protocol.ts';

/** How long to assume a silent rider still holds the same keys. */
const MAX_GUESSES = 15;
/** Early inputs worth keeping. A longer backlog only adds delay to the controls. */
const MAX_QUEUE = 6;
const RETIME_TICKS = TICK_RATE / 2;

interface Rider {
  slot: number;
  cart: CartState;
  /** Inputs received but not yet simulated. */
  queue: CartInput[];
  held: CartInput;
  /** Inputs received and dealt with. */
  received: number;
  /** Ticks simulated with a guess because the real input was late. */
  guesses: number;
  /** Ticks to sit still, so a slower connection's inputs arrive in time again. */
  pause: number;
  /** Ticks spent paused. Only these may be caught up, so nobody can speed up time. */
  spare: number;
  lowestQueue: number;
  lowestGuesses: number;
}

export class Race {
  readonly riders = new Map<string, Rider>();
  private readonly track: Track;
  private ticks = 0;

  constructor(track: Track) {
    this.track = track;
  }

  join(id: string): void {
    const taken = new Set([...this.riders.values()].map((r) => r.slot));
    let slot = 0;
    while (taken.has(slot)) slot++;
    this.riders.set(id, {
      slot,
      cart: createCart(this.track, slot % MAX_RIDERS),
      queue: [],
      held: { ...NO_INPUT },
      received: 0,
      guesses: 0,
      pause: 0,
      spare: 0,
      lowestQueue: Infinity,
      lowestGuesses: Infinity,
    });
  }

  leave(id: string): void {
    this.riders.delete(id);
  }

  receive(id: string, message: unknown): void {
    const rider = this.riders.get(id);
    if (!rider || !Array.isArray(message)) return;
    for (const raw of message.slice(0, TICK_RATE)) {
      const input = unpackInput(raw);
      if (rider.guesses > 0) {
        // Too late: this tick was already simulated with a guess.
        rider.guesses--;
        this.skip(rider, input);
      } else {
        rider.queue.push(input);
      }
    }
    while (rider.queue.length > MAX_QUEUE) this.skip(rider, rider.queue.shift()!);
  }

  tick(): void {
    this.ticks++;
    for (const rider of this.riders.values()) {
      this.advance(rider);
      rider.lowestQueue = Math.min(rider.lowestQueue, rider.queue.length);
      rider.lowestGuesses = Math.min(rider.lowestGuesses, rider.guesses);
      if (this.ticks % RETIME_TICKS === 0) this.retime(rider);
    }
  }

  snapshot(): Snapshot {
    return new Map([...this.riders].map(([id, r]) => [
      id,
      { slot: r.slot, ack: r.received + r.guesses, input: { ...r.held }, cart: { ...r.cart } },
    ]));
  }

  private advance(rider: Rider): void {
    if (rider.pause > 0) {
      rider.pause--;
      rider.spare = Math.min(MAX_QUEUE, rider.spare + 1);
    } else if (rider.queue.length > 0) {
      this.apply(rider, rider.queue.shift()!);
    } else if (rider.received > 0) {
      if (rider.guesses < MAX_GUESSES) rider.guesses++;
      else rider.held = { ...NO_INPUT };
      this.step(rider);
    }
  }

  /** Runs twice a second. Adapts to the connection so inputs arrive neither late nor early. */
  private retime(rider: Rider): void {
    for (let i = 0; i < rider.lowestQueue && rider.queue.length > 0; i++) {
      const input = rider.queue.shift()!;
      if (rider.spare > 0) {
        rider.spare--;
        this.apply(rider, input);
      } else {
        this.skip(rider, input);
      }
    }
    if (rider.lowestGuesses < MAX_GUESSES) rider.pause = rider.lowestGuesses;
    rider.lowestQueue = Infinity;
    rider.lowestGuesses = Infinity;
  }

  private apply(rider: Rider, input: CartInput): void {
    this.skip(rider, input);
    this.step(rider);
  }

  /** Notes what the rider is holding without spending a tick on it. */
  private skip(rider: Rider, input: CartInput): void {
    rider.received++;
    rider.held = { ...input, reset: input.reset || rider.held.reset };
  }

  private step(rider: Rider): void {
    stepCart(rider.cart, rider.held, this.track);
    rider.held.reset = false;
  }
}
