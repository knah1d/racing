import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot } from './autopilot.ts';
import { axlePosition, createCart, KINDS, NO_INPUT, stepCart, TICK_RATE, TUNING, type CartInput } from './cart.ts';
import { dryLine, mudAt, pickWeather, withMud } from './mud.ts';
import { locate, ROADS, track, wrapAngle } from './track.ts';

const GO: CartInput = { ...NO_INPUT, throttle: 1 };

for (const { name, track } of ROADS) test(`fences never fold over themselves or cross another part of the track: ${name}`, () => {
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

for (const { name, track } of ROADS) test(`the starting grid puts eight carts on the road, apart, behind the line: ${name}`, () => {
  const grid = Array.from({ length: 8 }, (_, slot) => createCart(track, slot));
  grid.forEach((cart, i) => {
    const at = locate(track, cart.x, cart.z);
    // With both wheels.
    assert.ok(at.distance < track.halfWidth - 1.2);
    assert.ok(at.along > track.length - 40);
    for (const other of grid.slice(i + 1)) assert.ok(Math.hypot(cart.x - other.x, cart.z - other.z) > 3.5);
  });
});

test('steering right turns towards the right-hand side', () => {
  const cart = createCart(track);
  const start = { ...cart };
  for (let i = 0; i < 100; i++) stepCart(cart, { ...GO, steer: 1 }, track);
  const rightX = -Math.cos(start.heading);
  const rightZ = Math.sin(start.heading);
  assert.ok((cart.x - start.x) * rightX + (cart.z - start.z) * rightZ > 1);
});

function lapTime(pacing: 'smart' | 'always' | 'never') {
  const cart = createCart(track);
  let fieldTicks = 0;
  for (let ticks = 0; cart.lap < 3 && ticks < 400 * TICK_RATE; ticks++) {
    stepCart(cart, autopilot(track, cart, pacing), track);
    if (cart.offRoad) fieldTicks++;
  }
  assert.equal(cart.lap, 3, `${pacing}: never finished`);
  return { seconds: cart.lastLapTicks / TICK_RATE, fieldTicks };
}

test('pacing the oxen beats both galloping nonstop and never galloping', (t) => {
  const [smart, always, never] = [lapTime('smart'), lapTime('always'), lapTime('never')];
  t.diagnostic(`${track.length.toFixed(0)}m lap: paced ${smart.seconds.toFixed(1)}s, nonstop ${always.seconds.toFixed(1)}s, trot only ${never.seconds.toFixed(1)}s`);
  assert.equal(smart.fieldTicks, 0);
  assert.ok(smart.seconds < always.seconds - 3);
  assert.ok(smart.seconds < never.seconds - 3);
});

test('exhausted oxen slow down and refuse to gallop until they get their breath back', () => {
  const cart = createCart(track);
  const urge = { ...GO, urge: true };
  const straight = (input: CartInput) => {
    stepCart(cart, input, track);
    // Hold it on the straight, to test breath alone.
    Object.assign(cart, { x: 0, z: 0, heading: 0, cartHeading: 0, offRoad: false });
  };
  for (let i = 0; i < 4 * TICK_RATE; i++) straight(urge);
  assert.ok(cart.speed > TUNING.trotSpeed + 2);
  for (let i = 0; i < 7 * TICK_RATE; i++) straight(urge);
  assert.ok(cart.winded);
  assert.ok(cart.speed <= TUNING.windedSpeed + 0.01);
  for (let i = 0; i < 6 * TICK_RATE; i++) straight(GO);
  assert.ok(!cart.winded);
});

/** Drives a constant turn in open ground and reports what the cart does. */
function circle(input: Partial<CartInput>, seconds: number) {
  const open = { ...track, wallDistance: Infinity, halfWidth: Infinity };
  const cart = createCart(open);
  let tilt = 0;
  let fold = 0;
  for (let i = 0; i < 3 * TICK_RATE; i++) stepCart(cart, { ...GO, ...input, steer: 0 }, open);
  for (let i = 0; i < seconds * TICK_RATE; i++) {
    stepCart(cart, { ...GO, ...input }, open);
    tilt = Math.max(tilt, Math.abs(cart.tilt));
    fold = Math.max(fold, Math.abs(wrapAngle(cart.heading - cart.cartHeading)));
  }
  return { cart, tilt, fold };
}

test('the cart lags behind a turn, then straightens out behind the oxen', () => {
  const { cart, fold } = circle({ steer: 1 }, 2);
  assert.ok(fold > 0.2 && fold < 1.2, `fold ${fold}`);
  for (let i = 0; i < 4 * TICK_RATE; i++) stepCart(cart, GO, track);
  assert.ok(Math.abs(wrapAngle(cart.heading - cart.cartHeading)) < 0.05);
});

test('a hard turn lifts a wheel at a gallop but not at a trot', () => {
  assert.ok(circle({ steer: 1 }, 3).tilt < 0.15);
  const gallop = circle({ steer: 1, urge: true }, 3);
  assert.ok(gallop.tilt > 0.4, `tilt ${gallop.tilt}`);
  assert.ok(gallop.cart.speed < TUNING.gallopSpeed - 1);
});

test('neither the oxen nor the cart can get through the fence', () => {
  const cart = createCart(track);
  for (let i = 0; i < 60 * TICK_RATE; i++) {
    // Weave at a gallop to hit the fence from every angle.
    stepCart(cart, { ...GO, urge: true, steer: Math.sin(i / 70) * 1.5 }, track);
    const axle = axlePosition(cart);
    assert.ok(locate(track, cart.x, cart.z).distance <= track.wallDistance + 1e-6);
    assert.ok(locate(track, axle.x, axle.z).distance <= track.wallDistance + 0.1);
  }
});

test('shuffling over the start line does not count laps', () => {
  const cart = createCart(track);
  for (let i = 0; i < 20; i++) {
    for (let k = 0; k < 90; k++) stepCart(cart, GO, track);
    cart.heading = wrapAngle(cart.heading + Math.PI);
  }
  assert.ok(cart.lap <= 1);
});

test('reset returns the cart to the centre line, facing forwards', () => {
  const cart = createCart(track);
  for (let i = 0; i < 400; i++) stepCart(cart, { ...GO, steer: 0.5 }, track);
  stepCart(cart, { ...NO_INPUT, reset: true }, track);
  const at = locate(track, cart.x, cart.z);
  assert.ok(at.distance < 0.01);
  assert.ok(Math.sin(cart.heading) * at.tx + Math.cos(cart.heading) * at.tz > 0.99);
});

test('mud always leaves a dry way past it, and none lies at the start', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { mud } = withMud(track, seed);
    assert.ok(mud!.length >= 5);
    for (let along = 0; along < track.length; along += 2) {
      const line = dryLine(mud, along, 0, track.halfWidth);
      for (const side of [-1.1, 1.1]) assert.equal(mudAt(mud, along, line + side), 0, `seed ${seed}: wet at ${along}m`);
      assert.ok(Math.abs(line) < track.halfWidth - 1);
    }
    for (let side = -4; side <= 4; side++) for (const along of [0, 30, track.length - 30]) assert.equal(mudAt(mud, along, side), 0);
  }
  assert.deepEqual(withMud(track, 7), withMud(track, 7));
  assert.notDeepEqual(withMud(track, 7).mud, withMud(track, 8).mud);
  assert.equal(withMud(withMud(track, 7), 0).mud, undefined);
});

test('about one race in three is muddy', () => {
  const muddy = Array.from({ length: 999 }, (_, i) => pickWeather(() => i / 999)).filter(Boolean).length;
  assert.equal(muddy, 333);
});

/** Seconds for two laps by a good driver, who goes round the mud or straight through it. */
function twoLaps(kind: number, seed = 0, careful = false): number {
  const road = withMud(track, seed);
  const cart = createCart(road, 0, kind);
  let galloping = false;
  let side = 0;
  let ticks = 0;
  for (; cart.lap < 3; ticks++) {
    assert.ok(ticks < 400 * TICK_RATE, 'never finished');
    galloping = !cart.winded && cart.stamina > (galloping ? 0.06 : 0.6);
    const line = careful ? dryLine(road.mud, locate(track, cart.x, cart.z).along, 0, track.halfWidth) : 0;
    side += Math.min(0.04, Math.max(-0.04, line - side));
    stepCart(cart, autopilot(track, cart, 'smart', { side, effort: 1, gallop: galloping }), road);
  }
  return ticks / TICK_RATE;
}

test('no cart is the best one: driven well, all four take about as long', (t) => {
  const dry = KINDS.map((_, kind) => twoLaps(kind));
  const wet = KINDS.map((_, kind) => twoLaps(kind, 11, true));
  t.diagnostic(`dry ${dry.map((s) => s.toFixed(1))}, round the mud ${wet.map((s) => s.toFixed(1))}`);
  for (const times of [dry, wet]) assert.ok(Math.max(...times) - Math.min(...times) < 3, `${times}`);
});

test('mud costs time: least with the heavy cart, most with the racing one', () => {
  const lost = KINDS.map((_, kind) => twoLaps(kind, 11) - twoLaps(kind));
  const [village, racer, loader] = lost;
  assert.ok(loader > 2 && village > loader + 10 && racer > village + 5, `${lost}`);
});
