import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot, place } from './autopilot.ts';
import { createCart, KINDS, NO_INPUT, stepCart, TICK_RATE, type CartState } from './cart.ts';
import { eaterOf, FEED, feed, feedLine, OVER, REFILL } from './fair.ts';
import { ROADS } from './track.ts';

const { track } = ROADS[2];
const treats = track.treats!;

/** A cart in its first lap, `metres` past a treat and `over` metres to its side of the road. */
function beside(index: number, over = OVER + 0.7, metres = 0): CartState {
  const { along, side } = treats[index];
  const at = track.samples[Math.round((along + metres) / track.spacing)];
  const right = side * over;
  return { ...createCart(track), lap: 1, stamina: 0.5, x: at.x - at.tz * right, z: at.z + at.tx * right };
}
const gained = (cart: CartState, bundles: number) => assert.ok(Math.abs(cart.stamina - 0.5 - FEED * bundles) < 1e-9, `${cart.stamina}`);

test('the food is spread over the lap, on both sides, and none of it at the start', () => {
  const gaps = treats.map(({ along }, i) => (treats[(i + 1) % treats.length].along - along + track.length) % track.length);
  assert.ok(Math.min(...gaps) > 60 && Math.max(...gaps) < 110, `${gaps}`);
  assert.ok(treats[0].along > 50 && treats.at(-1)!.along < track.length - 30);
  assert.ok(treats.some(({ side }) => side > 0) && treats.some(({ side }) => side < 0));
});

test('oxen that pass close get breath back, once each lap', () => {
  const cart = beside(1);
  feed(track, [cart]);
  gained(cart, 1);
  // Standing there gains nothing more, however long.
  for (let i = 0; i < REFILL * 3; i++) feed(track, [cart]);
  gained(cart, 1);
  // Nor does going back to one before it.
  Object.assign(cart, { x: beside(0).x, z: beside(0).z });
  feed(track, [cart]);
  gained(cart, 1);
  cart.lap = 2;
  feed(track, [cart]);
  gained(cart, 2);
});

test('nobody is fed from the middle of the road, from the other side, or before the race has begun', () => {
  for (const cart of [beside(2, 0), beside(2, OVER - 0.1), beside(2, -3), beside(2, 2.2, 6), { ...beside(2), lap: 0 }]) {
    feed(track, [cart]);
    assert.equal(cart.stamina, 0.5);
  }
});

test('a bundle goes to whoever is first; the next one is held out a moment later', () => {
  const [first, second] = [beside(3, OVER + 0.2, 1), beside(3, OVER + 1)];
  // Whatever order they are counted in.
  feed(track, [second, first]);
  assert.ok(first.ate > 0 && second.ate === 0);
  assert.equal(eaterOf(treats, 3, [second, first]), first);
  assert.equal(eaterOf(treats, 2, [second, first]), undefined);
  let ticks = 0;
  while (!second.ate) {
    feed(track, [second, first]);
    assert.ok(++ticks <= REFILL);
  }
  assert.ok(ticks > REFILL - 3);
});

test('on the other roads nothing is held out', () => {
  for (const { track } of ROADS.slice(0, 2)) {
    const cart = { ...createCart(track), lap: 1, stamina: 0.5 };
    feed(track, [cart]);
    assert.equal(cart.stamina, 0.5);
  }
});

/** Seconds for two laps by a good driver, who takes the food or drives past it. */
function twoLaps(kind: number, eats: boolean): number {
  const cart = createCart(track, 0, kind);
  let gallop = false;
  let ticks = 0;
  for (; cart.lap < 3; ticks++) {
    assert.ok(ticks < 300 * TICK_RATE, 'never finished');
    gallop = !cart.winded && cart.stamina > (gallop ? 0.06 : 0.5);
    const side = eats ? feedLine(track, place(track, cart).along, 0, () => true) : 0;
    stepCart(cart, autopilot(track, cart, 'smart', { side, effort: 1, gallop }), track);
    feed(track, [cart]);
    assert.ok(!cart.offRoad, `${KINDS[kind].name} left the road`);
  }
  // Every bundle of both laps, the last of them included.
  if (eats) assert.equal(cart.ate, 3 * treats.length);
  return ticks / TICK_RATE;
}

test('the food is worth going for with every cart, and none of them is the best one', (t) => {
  const fed = KINDS.map((_, kind) => twoLaps(kind, true));
  const hungry = KINDS.map((_, kind) => twoLaps(kind, false));
  t.diagnostic(`fed ${fed.map((s) => s.toFixed(1))}, hungry ${hungry.map((s) => s.toFixed(1))}`);
  hungry.forEach((time, kind) => assert.ok(time > fed[kind] + 5, `${KINDS[kind].name}: ${time} against ${fed[kind]}`));
  assert.ok(Math.max(...fed) - Math.min(...fed) < 7, `${fed}`);
});

test('out of breath, one bundle is not quite enough to gallop again, two are', () => {
  const cart = { ...beside(0), stamina: 0, winded: true };
  feed(track, [cart]);
  stepCart(cart, NO_INPUT, track);
  assert.equal(cart.winded, true);
  Object.assign(cart, beside(1), { stamina: cart.stamina, winded: true, ate: cart.ate });
  feed(track, [cart]);
  for (let i = 0; i < 2; i++) stepCart(cart, NO_INPUT, track);
  assert.equal(cart.winded, false);
});
