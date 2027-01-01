import { autopilot, place } from '../sim/autopilot.ts';
import type { CartInput, CartState } from '../sim/cart.ts';
import { halfAt, type Track } from '../sim/track.ts';

/** How much of the steering is done for the player while they do not touch the reins. */
const HELP = 0.17;
/** This close to the edge of the road, it leads back towards the middle. */
const EDGE = 2.1;

/** Leans a beginner's steering along the road. The harder they pull themselves, the less it does. */
export function steady(track: Track, input: CartInput, cart: CartState): CartInput {
  const here = place(track, cart);
  const next = (here.along + 4 + Math.abs(cart.speed) * 0.5) % track.length;
  const side = Math.min(halfAt(track, next, 1) - EDGE, Math.max(EDGE - halfAt(track, next, -1), here.side));
  const along = autopilot(track, cart, 'never', { side, effort: 1 }).steer;
  return { ...input, steer: input.steer + along * HELP * (1 - Math.abs(input.steer)) };
}
