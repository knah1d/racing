import { autopilot, place } from '../sim/autopilot.ts';
import type { CartInput, CartState } from '../sim/cart.ts';
import type { Track } from '../sim/track.ts';

/** How much of the steering is done for the player while they do not touch the reins. */
const HELP = 0.17;
/** This close to the edge of the road, it leads back towards the middle. */
const EDGE = 2.1;

/** Leans a beginner's steering along the road. The harder they pull themselves, the less it does. */
export function steady(track: Track, input: CartInput, cart: CartState): CartInput {
  const most = track.halfWidth - EDGE;
  const side = Math.min(most, Math.max(-most, place(track, cart).side));
  const along = autopilot(track, cart, 'never', { side, effort: 1 }).steer;
  return { ...input, steer: input.steer + along * HELP * (1 - Math.abs(input.steer)) };
}
