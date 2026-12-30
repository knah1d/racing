import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot, place } from './autopilot.ts';
import { meet } from './bump.ts';
import { createCart, KINDS, NO_INPUT, stepCart, TICK_RATE, type CartInput, type CartState } from './cart.ts';
import { leap, LEAP, raceStep, raceTogether } from './heat.ts';
import { locate, track } from './track.ts';

const GO: CartInput = { ...NO_INPUT, throttle: 1 };
const GALLOP: CartInput = { ...GO, urge: true };

/** A racing cart on the straight after the start, `side` metres right of the middle. */
function onRoad(along: number, side: number, speed: number, kind = 0): CartState {
  const at = track.samples[Math.round(along / track.spacing)];
  const heading = Math.atan2(at.tx, at.tz);
  return { ...createCart(track, 0, kind), x: at.x - at.tz * side, z: at.z + at.tx * side, heading, cartHeading: heading, speed, lap: 1, nextCheckpoint: 1 };
}

/** Steers one cart into the side of another. Returns how far that one was moved, and the most speed each lost. */
function shove(attacker: number, victim: number) {
  const [a, b] = [onRoad(12, -3, 11, attacker), onRoad(13, 0.6, 9, victim)];
  let [moved, slowest] = [0, 9];
  for (let i = 0; i < 90; i++) {
    stepCart(a, { ...GALLOP, steer: i < 30 ? 0.6 : 0 }, track);
    stepCart(b, autopilot(track, b, 'never', { side: 0.6, effort: 1 }), track);
    meet([a, b]);
    moved = Math.max(moved, place(track, b).side - 0.6);
    slowest = Math.min(slowest, b.speed);
  }
  return { moved, slowest };
}

test('a shove moves the other cart aside, the light one furthest, and stops nobody', (t) => {
  const [racer, loader] = [1, 2];
  assert.ok(KINDS[loader].tuning.weight > KINDS[racer].tuning.weight);
  const [heavy, equal, light] = [shove(loader, racer), shove(0, 0), shove(racer, loader)];
  t.diagnostic(`moved ${[heavy, equal, light].map(({ moved }) => moved.toFixed(2) + 'm').join(', ')}`);
  assert.ok(heavy.moved > equal.moved + 0.3 && equal.moved > light.moved + 0.3 && light.moved > 0.4);
  for (const { slowest } of [heavy, equal, light]) assert.ok(slowest > 5, `slowed to ${slowest}`);
});

test('nobody can block the road: a standing cart is pushed aside and passed', () => {
  for (const kind of KINDS.keys()) {
    const [a, b] = [onRoad(12, 0, 11), onRoad(26, 0.1, 0, kind)];
    const ahead = () => locate(track, a.x, a.z).along - locate(track, b.x, b.z).along;
    let ticks = 0;
    for (; ahead() < 6; ticks++) {
      stepCart(a, GO, track);
      stepCart(b, NO_INPUT, track);
      meet([a, b]);
      assert.ok(a.speed > 3, `stopped by cart ${kind}`);
      assert.ok(ticks < 6 * TICK_RATE, `stuck behind cart ${kind}`);
    }
  }
});

test('carts never end up inside each other', () => {
  const carts = [onRoad(12, -1.5, 10), onRoad(12, 1.5, 10, 1), onRoad(20, 0, 7, 2), onRoad(28, 0.2, 7, 3)];
  let closest = Infinity;
  for (let i = 0; i < 40 * TICK_RATE; i++) {
    for (const cart of carts) stepCart(cart, autopilot(track, cart), track);
    meet(carts);
    for (const [k, a] of carts.entries()) for (const b of carts.slice(k + 1)) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    for (const cart of carts) assert.ok([cart.x, cart.z, cart.speed, cart.cartSpin].every(Number.isFinite));
  }
  assert.ok(closest > 1.2, `${closest}`);
});

test('whoever drives the wrong way, or is already home, is in no racer\u2019s way', () => {
  const [a, b] = [onRoad(12, 0, 8), onRoad(30, 0, 8)];
  b.heading = b.cartHeading = b.heading + Math.PI;
  for (let i = 0; i < 2 * TICK_RATE; i++) {
    for (const cart of [a, b]) stepCart(cart, GO, track);
    meet([a, b]);
    assert.equal(a.jolt + b.jolt, 0);
  }
  const [racing, home] = [onRoad(12, 0, 8), onRoad(13, 0, 8)];
  home.lap = 2;
  raceTogether(track, [racing, home], 100, 1);
  assert.equal(racing.jolt, 0);
  home.lap = 1;
  home.speed = 2;
  raceTogether(track, [racing, home], 100, 1);
  assert.ok(racing.jolt + home.jolt > 0);
});

test('past the finish nobody drives through anybody, or into their back', () => {
  // The first has already slowed down; the others come in at a gallop, right behind.
  const carts = [onRoad(6, 0.4, 5), onRoad(-4 + track.length, 0, 11.5, 1), onRoad(-15 + track.length, 0.6, 11.5, 3)];
  for (const cart of carts) cart.lap = 2;
  let closest = Infinity;
  let hardest = 0;
  for (let clock = 0; clock < 25 * TICK_RATE; clock++) {
    for (const cart of carts) raceStep(cart, GALLOP, clock, track, 1);
    raceTogether(track, carts, clock, 1);
    for (const [k, a] of carts.entries()) for (const b of carts.slice(k + 1)) closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    hardest = Math.max(hardest, ...carts.map(({ jolt }) => jolt));
  }
  assert.ok(closest > 1.8, `${closest} m apart`);
  assert.ok(hardest < 0.6, `knocked as hard as ${hardest}`);
  for (const { speed } of carts) assert.ok(speed > 3, `${speed} m/s`);
});

test('oxen tire more slowly close behind another cart', () => {
  const [lead, close, far] = [onRoad(40, 0, 10), onRoad(31, 0, 10), onRoad(12, 0, 10)];
  for (let i = 0; i < 2 * TICK_RATE; i++) {
    for (const cart of [lead, close, far]) stepCart(cart, { ...autopilot(track, cart), urge: true }, track);
    meet([lead, close, far]);
  }
  assert.ok(close.shelter > 0.9 && lead.shelter === 0 && far.shelter === 0, `${[lead, close, far].map((c) => c.shelter)}`);
  assert.ok(close.stamina > lead.stamina + 0.05);
  assert.ok(Math.abs(far.stamina - lead.stamina) < 1e-6);
});

test('calling the oxen right at the start signal gives a flying start; holding the button or sleeping does not', () => {
  assert.equal(leap(0), LEAP);
  assert.ok(leap(8) === LEAP && leap(20) < LEAP && leap(20) > 0 && leap(-6) > 0);
  assert.deepEqual([leap(-30), leap(40)], [0, 0]);
  /** Metres from the grid two seconds after the signal, when the button goes down at `press`. */
  const start = (press: number) => {
    const cart = createCart(track);
    const from = { ...cart };
    for (let clock = -60; clock < 120; clock++) raceStep(cart, clock >= press ? GALLOP : GO, clock, track, 1);
    return Math.hypot(cart.x - from.x, cart.z - from.z);
  };
  const [held, right, late] = [start(-60), start(0), start(40)];
  assert.ok(right > held + 2 && right > late + 2, `${[held, right, late]}`);
  // Only once: letting go and calling again gives nothing.
  const cart = createCart(track);
  for (let clock = 0; clock < 20; clock++) raceStep(cart, clock % 2 ? GO : GALLOP, clock, track, 1);
  assert.ok(cart.speed < LEAP + 2);
});
