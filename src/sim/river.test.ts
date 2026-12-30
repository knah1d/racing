import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot, place } from './autopilot.ts';
import { createCart, KINDS, NO_INPUT, stepCart, TICK_RATE, TUNING, type CartState } from './cart.ts';
import { BRIDGE, FIRM, firmLine, FORD, groundAt, nearBridge, onBridge, sinkAt, WIND } from './river.ts';
import { locate, ROADS, wrapAngle } from './track.ts';

const { track } = ROADS[1];
const { length, halfWidth } = track;

test('the firm track runs all the way round, inside the road and over the bridge', () => {
  let bridged = false;
  for (let along = 0; along < length; along += 0.5) {
    const firm = firmLine(track, along);
    assert.ok(Math.abs(firm) + FIRM < halfWidth, `leaves the road at ${along}m`);
    assert.ok(Math.abs(firmLine(track, along + 0.5) - firm) < 0.2, `turns too sharply at ${along}m`);
    for (const side of [-0.9, 0, 0.9]) assert.equal(sinkAt(track, along, firm + side), 0, `soft at ${along}m`);
    bridged ||= onBridge(along, firm);
  }
  assert.ok(bridged);
  assert.ok(Math.abs(firmLine(track, 0)) < 1e-6 && Math.abs(firmLine(track, length)) < 1e-6);
});

test('sand is deep beside it everywhere, and the channel is wet beside the bridge', () => {
  for (let along = 0; along < length; along += 0.5) {
    if (nearBridge(along) > 0) continue;
    for (const side of [-4, 4]) assert.ok(sinkAt(track, along, firmLine(track, along) + side) > 0.5, `firm beside the track at ${along}m`);
  }
  assert.equal(groundAt(track, FORD.along, BRIDGE.side), 'planks');
  assert.equal(groundAt(track, FORD.along, 0), 'water');
  assert.equal(groundAt(track, FORD.along + 60, 0), 'sand');
  assert.equal(groundAt(ROADS[0].track, FORD.along, 0), 'earth');
});

/** Seconds for two laps by a good driver who keeps to this line. */
function twoLaps(kind: number, line: (along: number) => number): number {
  const cart = createCart(track, 0, kind);
  let galloping = false;
  let ticks = 0;
  for (; cart.lap < 3; ticks++) {
    assert.ok(ticks < 400 * TICK_RATE, 'never finished');
    galloping = !cart.winded && cart.stamina > (galloping ? 0.06 : 0.5);
    const { along } = locate(track, cart.x, cart.z);
    const side = line((along + 4 + cart.speed * 0.5) % length);
    stepCart(cart, autopilot(track, cart, 'smart', { side, effort: 1, gallop: galloping }), track);
  }
  return ticks / TICK_RATE;
}

test('finding the firm track is what wins, with every cart, and none of them is the best one', (t) => {
  const firm = KINDS.map((_, kind) => twoLaps(kind, (along) => firmLine(track, along)));
  const middle = KINDS.map((_, kind) => twoLaps(kind, () => 0));
  t.diagnostic(`on the firm track ${firm.map((s) => s.toFixed(1))}, down the middle ${middle.map((s) => s.toFixed(1))}`);
  middle.forEach((time, kind) => assert.ok(time > firm[kind] + 5, `${KINDS[kind].name}: ${time} against ${firm[kind]}`));
  assert.ok(Math.max(...firm) - Math.min(...firm) < 4, `${firm}`);
});

test('the bridge is worth going for, but wading costs only a few seconds', (t) => {
  const over = twoLaps(0, (along) => firmLine(track, along));
  const wading = twoLaps(0, (along) => firmLine(track, along) * (1 - nearBridge(along)) + 1.5 * nearBridge(along));
  t.diagnostic(`wading costs ${((wading - over) / 2).toFixed(1)}s a lap`);
  assert.ok(wading - over > 3 && wading - over < 12);
});

/** How fast a trot gets after ten seconds, and how much breath a second at a gallop costs. */
function run(heading: number, shelter = 0) {
  const pull = (urge: boolean, ticks: number) => {
    const cart = createCart(track);
    for (let i = 0; i < ticks; i++) {
      stepCart(cart, { ...NO_INPUT, throttle: 1, urge }, track);
      // Always on the firm start, facing the same way.
      Object.assign(cart, { x: track.samples[0].x, z: track.samples[0].z, heading, cartHeading: heading, shelter });
    }
    return cart;
  };
  return { trot: pull(false, 10 * TICK_RATE).speed, breath: 1 - pull(true, 2 * TICK_RATE).stamina };
}

test('the wind helps from behind and hinders from the front, less so close behind another cart', () => {
  const [behind, against, hidden] = [run(WIND), run(WIND + Math.PI), run(WIND + Math.PI, 1)];
  const { trotSpeed, gallopTime } = TUNING;
  assert.ok(behind.trot > trotSpeed + 0.8 && against.trot < trotSpeed - 0.8, `${behind.trot} ${against.trot}`);
  assert.ok(hidden.trot > against.trot + 0.6 && hidden.trot < trotSpeed);
  assert.ok(behind.breath < 2 / gallopTime && against.breath > 2 / gallopTime && hidden.breath < against.breath, `${behind.breath} ${against.breath} ${hidden.breath}`);
});

test('a cart that misses the bridge slips into the water beside it, and never hangs on its posts', () => {
  for (const start of [-2.6, -1.4, 1.4, 2.6]) {
    const cart: CartState = createCart(track);
    const at = track.samples[Math.round((FORD.along - 24) / track.spacing)];
    const side = BRIDGE.side + start;
    Object.assign(cart, { x: at.x - at.tz * side, z: at.z + at.tx * side, heading: Math.atan2(at.tx, at.tz), cartHeading: Math.atan2(at.tx, at.tz), speed: 6 });
    let [stuck, wet, ticks] = [0, 0, 0];
    for (; place(track, cart).along < FORD.along + 24; ticks++) {
      assert.ok(ticks < 30 * TICK_RATE, `stuck when starting ${start}m beside it`);
      stepCart(cart, autopilot(track, cart, 'never', { side, effort: 1 }), track);
      const here = place(track, cart);
      if (Math.abs(here.along - FORD.along) >= BRIDGE.reach) continue;
      const over = Math.abs(here.side - BRIDGE.side);
      if (over > BRIDGE.half + 0.05 && over < 2.8) stuck++;
      if (cart.mud > 0.5) wet++;
      assert.ok(Math.abs(wrapAngle(cart.heading - Math.atan2(at.tx, at.tz))) < 1);
    }
    assert.ok(stuck < TICK_RATE, `${(stuck / TICK_RATE).toFixed(1)}s among the posts from ${start}m`);
    assert.ok(wet > 0, `dry feet from ${start}m`);
  }
});
