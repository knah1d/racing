import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot } from './autopilot.ts';
import { createBike, NO_INPUT, stepBike, TICK_RATE, type BikeInput } from './bike.ts';
import { locate, track, wrapAngle } from './track.ts';

const GO: BikeInput = { ...NO_INPUT, throttle: 1 };

test('barriers never fold over themselves or cross another part of the track', () => {
  const { samples, spacing, wallDistance, length } = track;
  for (let i = 0; i < samples.length; i++) {
    assert.ok(1 / Math.abs(samples[i].curvature) > wallDistance + 3, `corner too tight at sample ${i}`);
    for (let j = i + 1; j < samples.length; j++) {
      const gap = Math.min((j - i) * spacing, length - (j - i) * spacing);
      if (gap < 100) continue;
      const d = Math.hypot(samples[i].x - samples[j].x, samples[i].z - samples[j].z);
      assert.ok(d > wallDistance * 2 + 4, `samples ${i} and ${j} are only ${d.toFixed(1)}m apart`);
    }
  }
});

test('the starting grid puts eight bikes on the road, apart, behind the line', () => {
  const grid = Array.from({ length: 8 }, (_, slot) => createBike(track, slot));
  grid.forEach((bike, i) => {
    const at = locate(track, bike.x, bike.z);
    assert.ok(at.distance < track.halfWidth - 1);
    assert.ok(at.along > track.length - 40);
    for (const other of grid.slice(i + 1)) assert.ok(Math.hypot(bike.x - other.x, bike.z - other.z) > 3);
  });
});

test('steering right turns towards the right-hand side', () => {
  const bike = createBike(track);
  const start = { ...bike };
  for (let i = 0; i < 60; i++) stepBike(bike, { ...GO, steer: 1 }, track);
  const rightX = -Math.cos(start.heading);
  const rightZ = Math.sin(start.heading);
  assert.ok((bike.x - start.x) * rightX + (bike.z - start.z) * rightZ > 1);
});

test('a ridden lap stays on the asphalt and is timed', (t) => {
  const bike = createBike(track);
  let grassTicks = 0;
  let ticks = 0;
  while (bike.lap < 3 && ticks++ < 180 * TICK_RATE) {
    stepBike(bike, autopilot(bike), track);
    if (bike.offRoad) grassTicks++;
  }
  t.diagnostic(`track ${track.length.toFixed(0)}m, laps: last ${bike.lastLapTicks / TICK_RATE}s best ${bike.bestLapTicks / TICK_RATE}s`);
  assert.equal(bike.lap, 3);
  assert.equal(grassTicks, 0);
  assert.ok(bike.bestLapTicks > 20 * TICK_RATE);
});

test('full throttle with no steering cannot leave the barriers', () => {
  const bike = createBike(track);
  for (let i = 0; i < 60 * TICK_RATE; i++) {
    stepBike(bike, GO, track);
    assert.ok(locate(track, bike.x, bike.z).distance <= track.wallDistance + 1e-6);
  }
});

test('shuffling over the start line does not count laps', () => {
  const bike = createBike(track);
  for (let i = 0; i < 20; i++) {
    for (let k = 0; k < 90; k++) stepBike(bike, GO, track);
    bike.heading = wrapAngle(bike.heading + Math.PI);
  }
  assert.ok(bike.lap <= 1);
});

test('reset returns the bike to the centre line, facing forwards', () => {
  const bike = createBike(track);
  for (let i = 0; i < 400; i++) stepBike(bike, { ...GO, steer: 0.5 }, track);
  stepBike(bike, { ...NO_INPUT, reset: true }, track);
  const at = locate(track, bike.x, bike.z);
  assert.ok(at.distance < 0.01);
  assert.ok(Math.sin(bike.heading) * at.tx + Math.cos(bike.heading) * at.tz > 0.99);
});
