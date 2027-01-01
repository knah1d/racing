import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot, place } from '../sim/autopilot.ts';
import { createInRow, NO_INPUT, TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import { raceStep, raceTogether } from '../sim/heat.ts';
import { sinkAt } from '../sim/river.ts';
import { fenceAt, halfAt, ROADS, type Track } from '../sim/track.ts';
import { byWorth, friendsTrack } from './line.ts';
import { SEATS } from './protocol.ts';

const rows = ROADS.flatMap(({ track }) => SEATS.map((places) => friendsTrack(track.road, 7, places)));
const line = (track: Track) => track.row!.map((_, i) => createInRow(track, i));

/** Everybody drives for so many seconds. Returns the longest that somebody went slower than walking once they were under way. */
function drive(track: Track, carts: CartState[], seconds: number, input: (cart: CartState, i: number) => CartInput): number {
  const slow = carts.map(() => 0);
  let longest = 0;
  for (let tick = 0; tick < seconds * TICK_RATE; tick++) {
    carts.forEach((cart, i) => raceStep(cart, input(cart, i), tick, track, 3));
    raceTogether(track, carts, tick, 3);
    if (tick > 3 * TICK_RATE) carts.forEach((cart, i) => (longest = Math.max(longest, (slow[i] = cart.speed < 2 ? slow[i] + 1 : 0))));
  }
  return longest / TICK_RATE;
}

test('friends stand side by side behind the line, on firm ground and clear of the fence', () => {
  for (const track of rows) {
    const about = `${track.row!.length} on road ${track.road}`;
    const carts = line(track).map((cart) => ({ cart, ...place(track, cart) }));
    const [s] = track.samples;
    for (const [i, { cart, along, side }] of carts.entries()) {
      assert.ok(Math.abs((cart.x - s.x) * s.tx + (cart.z - s.z) * s.tz + 4.5) < 1e-9, `${about}: ${i} is not level with the others`);
      assert.ok(Math.abs(side) < fenceAt(track, along, side) - 1.5, `${about}: ${i} stands in the fence`);
      assert.ok(Math.abs(side) + 0.9 < halfAt(track, along, side) + 0.5, `${about}: ${i} stands in the grass`);
      if (track.field) assert.ok(!track.bank || sinkAt(track, along, side) < 0.2, `${about}: ${i} stands in deep sand`);
      if (i) assert.ok(Math.hypot(cart.x - carts[i - 1].cart.x, cart.z - carts[i - 1].cart.z) >= 2.95, `${about}: ${i} stands too close to the next`);
    }
  }
});

test('the wide ground ends, and the road beyond it is the one of every other race', () => {
  for (const track of rows) {
    const plain = ROADS[track.road].track;
    for (let along = 160; along < track.length - 42; along += 3) {
      for (const side of [-1, 1]) {
        assert.equal(fenceAt(track, along, side), plain.wallDistance);
        assert.equal(halfAt(track, along, side), plain.halfWidth);
      }
    }
    // Two fit on the ordinary road.
    assert.equal(!!track.field, track.row!.length > 2);
    assert.equal(plain.field ?? plain.row, undefined);
  }
});

test('nobody gets stuck where ten carts squeeze into the road', () => {
  for (const { track: { road } } of ROADS) {
    const track = friendsTrack(road, 7, 10);
    const carts = line(track);
    const tastes = carts.map((_, i) => (i / 9 - 0.5) * 3);
    const slow = drive(track, carts, 30, (cart, i) => autopilot(track, cart, 'always', { side: tastes[i], effort: 0.95 }));
    assert.ok(slow < 1.5, `road ${road}: slower than walking for ${slow} s`);
    for (const cart of carts) assert.ok(place(track, cart).along > 90, `road ${road}: somebody is still at the start`);
  }
});

test('whoever holds on to the fence is led into the road', () => {
  for (const { track: { road } } of ROADS) {
    const track = friendsTrack(road, 7, 10);
    for (const [i, steer] of [[0, -0.3], [9, 0.3]]) {
      const cart = createInRow(track, i);
      const slow = drive(track, [cart], 25, () => ({ ...NO_INPUT, throttle: 1, steer }));
      assert.ok(slow < 1.5, `road ${road}: stuck for ${slow} s`);
      assert.ok(place(track, cart).along > 60, `road ${road}: still at the start`);
    }
  }
});

test('every place of a row is given out once', () => {
  for (const places of SEATS) assert.deepEqual([...byWorth(places)].sort((a, b) => a - b), [...Array(places).keys()]);
  assert.equal(byWorth(6)[0], 2);
});
