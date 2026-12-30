import { autopilot, place } from '../sim/autopilot.ts';
import type { CartInput, CartState } from '../sim/cart.ts';

/** How much of the steering is done for the player while they do not touch the reins. */
const HELP = 0.17;
/** Past this far from the middle, it leads back towards it. */
const EDGE = 2.4;

/** Leans a beginner's steering along the road. The harder they pull themselves, the less it does. */
export function steady(input: CartInput, cart: CartState): CartInput {
  const side = Math.min(EDGE, Math.max(-EDGE, place(cart).side));
  const along = autopilot(cart, 'never', { side, effort: 1 }).steer;
  return { ...input, steer: input.steer + along * HELP * (1 - Math.abs(input.steer)) };
}
