// Drives a cart like a person would, through the same controls. Used by the
// computer's drivers, and by the tests to cover realistic laps.
import { tuningOf, type CartInput, type CartState } from './cart.ts';
import { locate, wrapAngle, type Track } from './track.ts';

type Pacing = 'smart' | 'always' | 'never';

export interface Style {
  /** Metres right of the centre line to keep to; negative is left. */
  side: number;
  /** Throttle while not galloping. */
  effort: number;
  /** Whether to gallop where the road allows it. Left out, it follows the pacing. */
  gallop?: boolean;
}

/** Metres right of the middle of the road, and along the lap. */
export function place(track: Track, { x, z }: { x: number; z: number }) {
  const at = locate(track, x, z);
  return { side: (z - at.z) * at.tx - (x - at.x) * at.tz, along: at.along };
}

/** `pacing` is how it spends the oxen's breath. */
export function autopilot(track: Track, cart: CartState, pacing: Pacing = 'smart', style: Style = { side: 0, effort: 1 }): CartInput {
  const { samples, spacing } = track;
  const T = tuningOf(cart);
  const here = Math.floor(locate(track, cart.x, cart.z).along / spacing);
  const ahead = (m: number) => samples[(here + Math.round(m / spacing)) % samples.length];
  const target = ahead(4 + cart.speed * 0.5);
  const x = target.x - target.tz * style.side;
  const z = target.z + target.tx * style.side;
  const error = wrapAngle(Math.atan2(x - cart.x, z - cart.z) - cart.heading);

  let allowed = Infinity;
  // Only who paces themselves looks at the bends ahead.
  if (pacing === 'smart') for (let m = 0; m < 30; m += spacing) {
    const corner = Math.sqrt((T.tiltStart * 0.9) / Math.max(Math.abs(ahead(m).curvature), 1e-4));
    allowed = Math.min(allowed, Math.sqrt(corner ** 2 + 2 * T.slowing * m));
  }
  // Gallop in long bursts: once above a trot, keep going until almost out of breath.
  const fresh = style.gallop ?? cart.stamina > (cart.speed > T.trotSpeed + 0.01 ? 0.06 : 0.5);
  const urge = pacing === 'always' || (pacing === 'smart' && fresh && cart.speed < allowed);
  return {
    throttle: style.effort,
    brake: pacing === 'smart' && cart.speed > allowed + 1.5 ? 1 : 0,
    steer: Math.max(-1, Math.min(1, -error * 3)),
    urge,
    reset: false,
  };
}
