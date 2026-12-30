// What carts do to each other: they push, knock each other aside, and give shelter from the wind.
// As pure as cart.ts, for the same reason.
import { axlePosition, TICK_RATE, tuningOf, type CartState } from './cart.ts';

const DT = 1 / TICK_RATE;
/** From the yoke to the oxen's foreheads, in metres. */
const NOSE = 1;
/** Two carts touch when their middle lines are this close. */
const WIDTH = 2.1;
/** How much of a knock comes back. */
const BOUNCE = 0.45;
/** Touching carts are moved apart at most this far in a tick. */
const APART = 0.07;
/** Knocks move a cart aside more than they slow it down: a race should go on. */
const ASIDE = 3.2;
const ONWARD = 0.55;
/** Whoever runs into the back of another slips off to the side this fast, in metres per tick. */
const SLIP = 0.035;
/** No knock takes more than this share of a cart's speed, so nobody can be stopped. */
const HARDEST = 0.3;
/** A knock this fast, in m/s, is as hard as they are felt. */
const FULL_JOLT = 4;

/** Shelter reaches this far behind a cart, and this far to either side. */
const LEE = 9;
const LEE_WIDTH = 1.5;

type Point = { x: number; z: number };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const noseOf = ({ x, z, heading }: CartState): Point => ({ x: x + Math.sin(heading) * NOSE, z: z + Math.cos(heading) * NOSE });

/** Where two lines come closest: how far along each, 0..1. */
function closest(a: Point, a2: Point, b: Point, b2: Point): [number, number] {
  const [ux, uz, vx, vz] = [a2.x - a.x, a2.z - a.z, b2.x - b.x, b2.z - b.z];
  const [wx, wz] = [a.x - b.x, a.z - b.z];
  const [uu, uv, vv, uw, vw] = [ux * ux + uz * uz, ux * vx + uz * vz, vx * vx + vz * vz, ux * wx + uz * wz, vx * wx + vz * wz];
  const across = uu * vv - uv * uv;
  // Side by side any place will do; the middle keeps them from turning each other round.
  const s = across > 0.02 * uu * vv ? clamp((uv * vw - vv * uw) / across, 0, 1) : 0.5;
  const t = clamp((uv * s + vw) / vv, 0, 1);
  return [clamp((uv * t - uw) / uu, 0, 1), t];
}

/** Knocks a cart by a change of speed. `at` runs from the oxen's noses (0) to the axle (1). */
function knock(cart: CartState, x: number, z: number, at: number): void {
  const [sin, cos] = [Math.sin(cart.heading), Math.cos(cart.heading)];
  const along = x * sin + z * cos;
  const [sideX, sideZ] = [(x - along * sin) * ASIDE, (z - along * cos) * ASIDE];
  const onward = along * ONWARD;
  cart.speed = onward < 0 && cart.speed > 0 ? Math.max(cart.speed * (1 - HARDEST), cart.speed + onward) : cart.speed + onward;
  // Hit in front, the whole team steps aside; hit behind, the cart swings round on its pole.
  const swing = at * 0.6;
  cart.shoveX += sideX * (1 - swing);
  cart.shoveZ += sideZ * (1 - swing);
  cart.cartSpin += ((sideZ * Math.sin(cart.cartHeading) - sideX * Math.cos(cart.cartHeading)) / tuningOf(cart).poleLength) * swing * 2;
}

/** Moves the one behind towards the side it is already on. */
function slip(behind: CartState, ahead: CartState): void {
  const [sin, cos] = [Math.sin(ahead.heading), Math.cos(ahead.heading)];
  const side = (behind.x - ahead.x) * cos - (behind.z - ahead.z) * sin >= 0 ? SLIP : -SLIP;
  behind.x += cos * side;
  behind.z -= sin * side;
}

function push(a: CartState, b: CartState): void {
  // Whoever drives the wrong way cannot hold up the race.
  if (Math.cos(a.heading - b.heading) < -0.3) return;
  const [a1, a2, b1, b2] = [noseOf(a), axlePosition(a), noseOf(b), axlePosition(b)];
  const [s, t] = closest(a1, a2, b1, b2);
  let x = a1.x + (a2.x - a1.x) * s - b1.x - (b2.x - b1.x) * t;
  let z = a1.z + (a2.z - a1.z) * s - b1.z - (b2.z - b1.z) * t;
  const distance = Math.hypot(x, z);
  if (distance >= WIDTH) return;
  if (distance > 0.01) [x, z] = [x / distance, z / distance];
  else [x, z] = [Math.cos(b.heading), -Math.sin(b.heading)];

  const [weighsA, weighsB] = [tuningOf(a).weight, tuningOf(b).weight];
  const [shareA, shareB] = [weighsB / (weighsA + weighsB), weighsA / (weighsA + weighsB)];
  const apart = Math.min(APART, (WIDTH - distance) * 0.3);
  a.x += x * apart * shareA;
  a.z += z * apart * shareA;
  b.x -= x * apart * shareB;
  b.z -= z * apart * shareB;
  if (s < 0.3 && t > 0.7) slip(a, b);
  else if (t < 0.3 && s > 0.7) slip(b, a);

  const velocity = (c: CartState) => [Math.sin(c.heading) * c.speed + c.shoveX, Math.cos(c.heading) * c.speed + c.shoveZ];
  const [[ax, az], [bx, bz]] = [velocity(a), velocity(b)];
  const closing = (bx - ax) * x + (bz - az) * z;
  if (closing <= 0) return;
  const change = closing * (1 + BOUNCE);
  knock(a, x * change * shareA, z * change * shareA, s);
  knock(b, -x * change * shareB, -z * change * shareB, t);
  a.jolt = Math.max(a.jolt, Math.min(1, (closing * shareA * 2) / FULL_JOLT));
  b.jolt = Math.max(b.jolt, Math.min(1, (closing * shareB * 2) / FULL_JOLT));
}

/** Whether `cart` runs close behind `other`, out of the wind. */
function sheltered(cart: CartState, other: CartState): boolean {
  if (cart.speed < 4 || other.speed < 4) return false;
  const [sin, cos] = [Math.sin(cart.heading), Math.cos(cart.heading)];
  const tail = axlePosition(other);
  const [dx, dz] = [tail.x - cart.x, tail.z - cart.z];
  const ahead = dx * sin + dz * cos;
  return ahead > NOSE && ahead < LEE && Math.abs(dz * sin - dx * cos) < LEE_WIDTH && Math.cos(cart.heading - other.heading) > 0.7;
}

/** Call once per tick, after every cart has moved, with those that are still racing. */
export function meet(carts: readonly CartState[]): void {
  carts.forEach((a, i) => {
    for (const b of carts.slice(i + 1)) if (Math.hypot(a.x - b.x, a.z - b.z) < 9) push(a, b);
  });
  for (const cart of carts) {
    const calm = carts.some((other) => other !== cart && sheltered(cart, other));
    cart.shelter = clamp(cart.shelter + (calm ? 2.5 : -2.5) * DT, 0, 1);
  }
}
