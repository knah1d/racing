// The rules of one race: the countdown, who is ahead and by how much, and who has finished.
// It knows nothing about who drives, so the computer race and the game server can share it.
import { autopilot, place } from './autopilot.ts';
import { meet } from './bump.ts';
import { AWAY, SILENT, stepCart, TICK_RATE, type CartInput, type CartState } from './cart.ts';
import { feed } from './fair.ts';
import { locate, type Track } from './track.ts';

/** How many laps a race can have. Friends start with the middle one; the computer always races the shortest. */
export const LAPS = [1, 2, 3] as const;
/** A second to look around, then 3, 2, 1. */
export const COUNTDOWN = 4 * TICK_RATE;
/** The oxen leap away when they are called at the start signal, or this many ticks before or after it. */
const EARLY = 0.2 * TICK_RATE;
const LATE = 0.45 * TICK_RATE;
/** The speed of the best leap, in m/s. */
export const LEAP = 4.5;
/** Gaps are timed at marks this far apart, in metres. */
const MARK = 5;

type Carts = ReadonlyMap<string, { readonly cart: CartState }>;

/** Metres driven since first crossing the start line. Negative on the starting grid. */
export function progress(track: Track, { x, z, lap, nextCheckpoint }: CartState): number {
  const { along } = locate(track, x, z);
  // Rolling back over the line puts a cart at the far end of a lap it has not driven.
  const rolledBack = nextCheckpoint === 1 && along > track.length / 2;
  return (lap - (rolledBack ? 2 : 1)) * track.length + along;
}

/** Moves a cart by one tick of the race: held until the start signal, and walking on by itself past the finish. */
export function raceStep(cart: CartState, input: CartInput, clock: number, track: Track, laps: number): void {
  if (clock < 0) {
    // Calling too early is no use, but nobody is punished for it either.
    if (!input.urge) cart.called = SILENT;
    else if (cart.called === SILENT) cart.called = clock;
    return;
  }
  if (input.urge && cart.called !== AWAY) {
    cart.speed += leap(cart.called === SILENT ? clock : cart.called);
    cart.called = AWAY;
  }
  // Each keeps to their own side of the road, so nobody walks through anybody.
  const home = () => autopilot(track, cart, 'never', { side: Math.min(3, Math.max(-3, place(track, cart).side)), effort: 0.6 });
  stepCart(cart, cart.lap > laps ? home() : input, track);
}

/** The speed won by calling at `clock`: most at the signal, then less and less. */
export function leap(clock: number): number {
  // A good reaction still counts as right on time.
  const off = clock < 0 ? -clock / EARLY : Math.max(0, clock - 0.2 * TICK_RATE) / (LATE - 0.2 * TICK_RATE);
  return off >= 1 ? 0 : LEAP * (1 - 0.6 * off);
}

/** Lets the carts push each other and grab what is held out to them, after all of them have moved. Whoever is home is out of everybody's way. */
export function raceTogether(track: Track, carts: Iterable<CartState>, clock: number, laps: number): void {
  if (clock < 0) return;
  const racing = [...carts].filter((cart) => cart.lap <= laps);
  meet(racing);
  feed(track, racing);
}

export class Heat {
  /** Ticks since the start signal. Negative while counting down. */
  clock = -COUNTDOWN;
  /** When each driver finished, by the same clock. */
  readonly finished = new Map<string, number>();
  readonly laps: number;
  private readonly track: Track;
  private driven = new Map<string, number>();
  /** When each driver first passed each mark. */
  private readonly passed = new Map<string, number[]>();

  constructor(track: Track, carts: Carts, laps: number) {
    this.track = track;
    this.laps = laps;
    this.measure(carts);
  }

  get started(): boolean {
    return this.clock >= 0;
  }

  /** The number to call out: 3, 2, 1, then 0. Higher while still looking around. */
  get count(): number {
    return Math.max(0, Math.ceil(-this.clock / TICK_RATE));
  }

  /** Call once per tick, after the carts have moved. */
  tick(carts: Carts): void {
    this.clock++;
    this.measure(carts);
    // Nobody shares a time: of two in the same tick, whoever is further over the line was first.
    for (const id of this.order()) {
      if (carts.get(id)!.cart.lap > this.laps && !this.finished.has(id)) this.finished.set(id, Math.max(this.clock, 1 + Math.max(...this.finished.values())));
    }
  }

  /** Takes over what the server knows for certain. */
  sync(clock: number, finished: ReadonlyMap<string, number>): void {
    this.clock = clock;
    this.finished.clear();
    for (const [id, time] of finished) this.finished.set(id, time);
  }

  /** Every driver, from first to last. */
  order(): string[] {
    const time = (id: string) => this.finished.get(id) ?? Number.MAX_VALUE;
    return [...this.driven.keys()].sort((a, b) => time(a) - time(b) || this.driven.get(b)! - this.driven.get(a)!);
  }

  /** How many ticks `behind` trails `ahead`, or null before both have passed a mark. */
  gap(ahead: string, behind: string): number | null {
    const [first, second] = [this.finished.get(ahead), this.finished.get(behind)];
    if (first !== undefined && second !== undefined) return second - first;
    const theirs = this.passed.get(behind) ?? [];
    const last = theirs.length - 1;
    const before = this.passed.get(ahead)?.[last];
    return before === undefined ? null : Math.max(0, theirs[last] - before);
  }

  private measure(carts: Carts): void {
    this.driven = new Map([...carts].map(([id, { cart }]) => [id, progress(this.track, cart)]));
    for (const [id, metres] of this.driven) {
      let marks = this.passed.get(id);
      if (!marks) this.passed.set(id, (marks = []));
      while (marks.length * MARK <= metres) marks.push(this.clock);
    }
  }
}
