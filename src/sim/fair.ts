// The road through the fair at night: along it people hold out bundles of grass for passing oxen.
// A bundle belongs to whoever gets there first, and it takes a moment to hold out the next.
// All of it is the same in every race, so best laps compare.
import { TICK_RATE, type CartState } from './cart.ts';
import { locate, type Track } from './track.ts';

/** A bundle held out over the road: metres along the lap, and from which side, 1 right or -1 left. */
export interface Treat {
  along: number;
  side: 1 | -1;
}

/** Share of a full breath that a bundle gives back. */
export const FEED = 0.22;
/** How near the oxen have to pass: metres along the road, and at least this far over to that side. */
const BESIDE = 1.5;
export const OVER = 1.5;
/** Ticks until the next bundle is held out. */
export const REFILL = 2.5 * TICK_RATE;

/** The one who took the bundle of this treat a moment ago, if any. */
export const eaterOf = (treats: readonly Treat[], index: number, carts: Iterable<CartState>): CartState | undefined =>
  [...carts].find(({ ate, chew }) => chew > 0 && (ate - 1) % treats.length === index);

/** Metres ahead to a treat, going round. Negative for one that was just passed. */
export const aheadTo = ({ length }: Track, { along }: Treat, from: number) => ((along - from + length * 1.5) % length) - length / 2;

/** The treat a cart has just passed without being fed, though the bundle was there to take; -1 if there is none. */
export function leftBy(cart: CartState, track: Track, carts: Iterable<CartState>): number {
  const { treats } = track;
  if (!treats) return -1;
  const { along } = locate(track, cart.x, cart.z);
  return treats.findIndex((treat, i) => Math.abs(aheadTo(track, treat, along) + 3) < 1 && cart.ate < cart.lap * treats.length + i + 1 && !eaterOf(treats, i, carts));
}

/** Where on the road to drive to be fed next, for somebody who would rather be at `side`. `wants` says whether they care for that treat. */
export function feedLine(track: Track, along: number, side: number, wants: (index: number) => boolean): number {
  const { treats = [] } = track;
  const index = treats.findIndex((treat) => {
    const ahead = aheadTo(track, treat, along);
    return ahead > -BESIDE && ahead < 30;
  });
  return index < 0 || !wants(index) ? side : treats[index].side * (OVER + 0.7);
}

/** Call once per tick, after every cart has moved, with those that are still racing. */
export function feed(track: Track, carts: readonly CartState[]): void {
  const { treats } = track;
  if (!treats) return;
  for (const cart of carts) cart.chew = Math.max(0, cart.chew - 1);
  const near = carts.flatMap((cart) => {
    if (!cart.lap) return [];
    const at = locate(track, cart.x, cart.z);
    const side = (cart.z - at.z) * at.tx - (cart.x - at.x) * at.tz;
    const index = treats.findIndex((treat) => Math.abs(aheadTo(track, treat, at.along)) < BESIDE && side * treat.side > OVER);
    // Each only once a lap, and only onwards, so standing still or turning back gains nothing.
    const serial = cart.lap * treats.length + index + 1;
    return index < 0 || serial <= cart.ate || eaterOf(treats, index, carts) ? [] : [{ cart, index, serial, late: aheadTo(track, treats[index], at.along) }];
  });
  // Of two at the same time, the one further ahead gets it.
  near.sort((a, b) => a.late - b.late);
  near.forEach(({ cart, index, serial }, i) => {
    if (near.findIndex((other) => other.index === index) < i) return;
    cart.ate = serial;
    cart.chew = REFILL;
    cart.stamina = Math.min(1, cart.stamina + FEED);
  });
}
