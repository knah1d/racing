// The story of a race: which moments in it are worth a shout, and when they come. Everything is measured in seconds,
// so it holds for a short road as for a long one, and for slow oxen as for fast ones. What is said is up to others.
import type { Prediction } from '../net/prediction.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { progress } from '../sim/heat.ts';

export type Moment =
  /** Away from the line. */
  | 'go'
  /** A cart was passed, or passed the player. */
  | 'pass' | 'lost'
  /** The player has been in front, or far behind, for a while. */
  | 'lead' | 'behind'
  /** They have caught up most of what they had lost. */
  | 'comeback'
  /** Side by side with somebody, late in the race. */
  | 'duel'
  /** They will win unless something happens; the last metres of somebody who may win; and of somebody who will not. */
  | 'near' | 'final' | 'late';

/** What the player's race looks like at one moment, in seconds. */
export interface Scene {
  /** Since the start signal; negative before it. */
  clock: number;
  /** The player's place, from 0, and how many race. */
  at: number;
  of: number;
  /** How much of the race is done, 0..1, and how long the rest will take. */
  share: number;
  left: number;
  /** How far away the cart in front and the one behind are, and the first of all; Infinity and 0 where there is none. */
  ahead: number;
  behind: number;
  lag: number;
}

/** A place counts once it has been held this long, so that two carts side by side are not passing each other all the way. */
const SETTLED = 0.7;
/** From here on it can be seen who will win: a share of the whole race, but not less or more than so many seconds. */
const NEAR = [0.16, 9, 16] as const;
/** With less than this over the next one, nobody is told that they will win. */
const SAFE = 1;
/** The last metres, and how close to the first one still has to be for them to matter. */
const FINAL = 5.5;
const HOPE = 1.5;
/** Too late for a shout. */
const OVER = 0.8;
/** Two carts this close are fighting; not worth a word before so much of the race is done. */
const CLOSE = 0.9;
const LATE = 0.55;
/** Somebody was as good as beaten, and has made up most of it. */
const BEATEN = 3.5;
const REGAINED = 2.8;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function look({ heat, self, selfId, track }: Prediction): Scene | null {
  if (!self) return null;
  const order = heat.order();
  const at = order.indexOf(selfId);
  const clock = heat.clock / TICK_RATE;
  const whole = track.length * heat.laps;
  const driven = progress(track, self.cart);
  const gap = (first?: string, second?: string) => (first && second ? (heat.gap(first, second) ?? Infinity) / TICK_RATE : Infinity);
  return {
    clock, at, of: order.length,
    share: clamp(driven / whole, 0, 1),
    // At the pace they have kept up so far, as the speed of oxen goes up and down all the time.
    left: Math.max(0, whole - driven) / Math.max(3, driven / Math.max(clock, 1)),
    ahead: gap(order[at - 1], selfId), behind: gap(selfId, order[at + 1]),
    lag: at ? gap(order[0], selfId) : 0,
  };
}

/** Follows one race. */
export function createStory() {
  const told = new Map<Moment, { times: number; clock: number }>();
  let place = -1;
  /** The last place that was held, since when the player has been where they are, and how long somebody has been beside them. */
  let rank = -1;
  let held = 0;
  let beside = 0;
  /** The furthest they have been behind the first, since they last caught up. */
  let worst = 0;

  /** Whether this may be told now. If so it counts as told. */
  function due(moment: Moment, clock: number, most = 1, rest = 0): boolean {
    const { times, clock: before } = told.get(moment) ?? { times: 0, clock: -Infinity };
    if (times >= most || clock - before < rest) return false;
    told.set(moment, { times: times + 1, clock });
    return true;
  }

  return {
    /** What has just happened, if it is worth a word: the most important thing first. Call once per frame. */
    next({ clock, at, of, share, left, ahead, behind, lag }: Scene, dt: number): Moment | null {
      held = at === place ? held + dt : 0;
      place = at;
      if (rank < 0) rank = at;
      if (clock < 0 || left < OVER) return null;
      beside = Math.min(ahead, behind) < CLOSE ? beside + dt : 0;
      if (lag < Infinity) worst = Math.max(worst, lag);
      const last = of > 1 && at === of - 1;
      const [part, least, most] = NEAR;
      const near = clamp((clock / Math.max(share, 0.01)) * part, least, most);

      if (left < FINAL) return (!at || ahead < HOPE) && due('final', clock) ? 'final' : null;
      if (left < near) {
        if (!at && behind > SAFE && held > SETTLED && left > FINAL + 2 && due('near', clock)) return 'near';
        if (at && ahead > 3 && due('late', clock)) return 'late';
      }
      const [from, settled] = [rank, held > SETTLED];
      if (settled) rank = at;
      if (share > LATE && at < 3 && beside > 1 && left > FINAL + 2 && due('duel', clock, 2, 14)) return 'duel';
      if (worst > BEATEN && worst - lag > REGAINED && !last) {
        worst = lag;
        if (due('comeback', clock, 2, 25)) return 'comeback';
      }
      // On the grid everybody is still finding their place.
      if (clock < 3) return clock > 1 && due('go', clock) ? 'go' : null;
      if (settled && at !== from) return at < from ? 'pass' : 'lost';
      // Anything that is no news waits until there is some, and is not worth it so close to the end.
      if (left < near + 6) return null;
      if (of > 1 && !at && held > 9 && due('lead', clock, 2, 30)) return 'lead';
      if (last && ahead > 3 && held > 6 && due('behind', clock, 2, 30)) return 'behind';
      return null;
    },
  };
}

/** How exciting it is, 0..1: more and more towards the end, and with somebody close by. */
export function tension({ clock, at, share, left, ahead, behind }: Scene): number {
  if (clock < 0 || left <= 0) return 0;
  const close = clamp(1.3 - Math.min(ahead, behind) / 2.5, 0.25, 1);
  const hope = !at || ahead < 4 ? 1 : 0.4;
  return Math.max(clamp(1 - (left - 4) / 14, 0, 1) * (0.4 + 0.6 * close) * hope, share > LATE && at < 3 ? 0.4 * clamp((close - 0.6) * 2.5, 0, 1) : 0);
}
