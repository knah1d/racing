import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROADS } from '../sim/track.ts';
import { createRide, type Going } from './ride.ts';
import { createRough } from './rough.ts';

const ROLLING: Going = { speed: 8, turning: 0, ground: [0, 0], tipped: 0, yoke: 0, shoved: 0, scraping: 0, pole: 4 };
/** Always the same ground. */
const dice = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;

test('a cart that stands does not move, and on a flat road nothing shakes it', () => {
  for (const speed of [0, 12]) {
    const ride = createRide(0);
    for (let i = 0; i < 180; i++) {
      ride.update(1 / 60, { ...ROLLING, speed });
      assert.deepEqual([...ride.blows], [0, 0]);
    }
    for (const { at } of [ride.lift, ride.roll, ride.pitch]) assert.ok(Math.abs(at) < 0.02, `${at}`);
    assert.ok(Math.abs(ride.wheels[0].turned * 0.78 - speed * 3) < 0.6, 'wheels roll as far as the cart goes');
  }
});

test('a wheel that the swing has lifted hangs, falls, and lands with a blow', () => {
  const ride = createRide(1);
  const go = (tipped: number, seconds: number) => {
    let [left, right] = [0, 0];
    for (let time = 0; time < seconds; time += 1 / 60) {
      ride.update(1 / 60, { ...ROLLING, tipped });
      [left, right] = [Math.max(left, ride.blows[0]), Math.max(right, ride.blows[1])];
    }
    return [left, right];
  };
  assert.deepEqual(go(0.25, 1), [0, 0]);
  assert.ok(Math.abs(ride.tipped() - 0.25) < 0.05, `hangs at ${ride.tipped()}`);
  const [left, right] = go(0, 0.6);
  assert.ok(left > 0.2 && right === 0, `blows of ${left} and ${right}`);
  assert.ok(Math.abs(ride.tipped()) < 0.01);
});

test('a slow phone shows the same ride as a fast one', () => {
  const rough = createRough(ROADS[0].track, dice(5));
  const drive = (fps: number) => {
    const ride = createRide(0);
    const lifts: number[] = [];
    let blows = 0;
    for (let i = 1; i <= fps * 20; i++) {
      const along = (i / fps) * ROLLING.speed;
      ride.update(1 / fps, { ...ROLLING, ground: [rough.at(along, -0.95), rough.at(along, 0.95)] });
      blows += ride.blows.filter((force) => force > 0.1).length;
      if (i % (fps / 10) === 0) lifts.push(ride.lift.at);
    }
    return { lifts, blows };
  };
  const [slow, fast] = [drive(30), drive(120)];
  const apart = slow.lifts.map((lift, i) => Math.abs(lift - fast.lifts[i]));
  assert.ok(apart.reduce((a, b) => a + b) / apart.length < 0.012, `${apart.reduce((a, b) => a + b) / apart.length} m apart`);
  assert.ok(slow.blows > 3 && Math.abs(slow.blows - fast.blows) < fast.blows * 0.5, `${slow.blows} and ${fast.blows} blows`);
});

test('the ground is uneven, but never a wall, and fits together at the start line', () => {
  for (const { track } of ROADS) {
    const rough = createRough(track, dice(9));
    for (let side = -track.halfWidth; side <= track.halfWidth; side += 0.5) {
      assert.ok(Math.abs(rough.at(0, side) - rough.at(track.length, side)) < 0.01, 'a step at the start line');
      let before = rough.at(0, side);
      for (let along = 0.25; along < track.length; along += 0.25) {
        const now = rough.at(along, side);
        assert.ok(Math.abs(now) < 0.25 && Math.abs(now - before) < 0.09, `${before} and then ${now}`);
        before = now;
      }
    }
  }
});
