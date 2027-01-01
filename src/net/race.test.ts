import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot } from '../sim/autopilot.ts';
import { NO_INPUT, TICK_RATE } from '../sim/cart.ts';
import { locate, ROADS, track } from '../sim/track.ts';
import { GARLAND, POT } from './attire.ts';
import { byWorth } from './line.ts';
import { Prediction } from './prediction.ts';
import { cleanName, CLOSING, packInput } from './protocol.ts';
import { ALL_READY, PATIENCE, Race } from './race.ts';

/** A room with these friends in it. */
function room(seats: number, ...names: string[]) {
  const race = new Race(0, seats);
  for (const name of names) assert.ok(race.join(name, `key-${name}`, name));
  const here = (...who: string[]) => who.forEach((name) => race.setHere(name, race.snapshot().nextRoad, false));
  /** They look at the road, and want the race to start. */
  const ready = (...who: string[]) => {
    here(...who);
    who.forEach((name) => race.setReady(name, race.round, true));
  };
  const wait = (ticks: number, driving: string[] = []) => {
    for (let i = 0; i < ticks; i++) {
      for (const name of driving) {
        const rider = [...race.riders.values()].find((r) => r.session === name)!;
        race.receive(name, [packInput(autopilot(track, rider.cart))]);
      }
      race.tick();
    }
  };
  const until = (what: string, check: () => boolean, driving: string[] = []) => {
    for (let i = 0; !check(); i++) {
      assert.ok(i < 400 * TICK_RATE, `never ${what}`);
      wait(1, driving);
    }
  };
  return { race, here, ready, wait, until };
}

for (const seats of [2, 3, 4]) {
  test(`a room for ${seats} waits until ${seats} have come and all are ready, and then counts three seconds`, () => {
    const names = ['a', 'b', 'c', 'd'].slice(0, seats);
    const last = names.at(-1)!;
    const { race, here, ready, wait } = room(seats, ...names.slice(0, -1));
    ready(...names.slice(0, -1));
    wait(5 * 60 * TICK_RATE);
    assert.equal(race.running, false, 'started without the last friend');
    race.join(last);
    here(last);
    wait(5 * 60 * TICK_RATE);
    assert.equal(race.running, false, 'started before the last friend was ready');
    race.setReady(last, race.round, true);
    wait(5);
    assert.equal(race.running, false, 'started with an empty board on the last cart');
    race.rename(last, last);
    race.setHere(last, -1, false);
    race.setReady(last, race.round, true);
    wait(5);
    assert.equal(race.running, false, 'started while the last friend had no road yet');
    here(last);
    wait(1);
    assert.deepEqual([race.running, race.snapshot().clock], [true, -ALL_READY]);
    assert.equal(race.join('stranger'), false, 'let one too many in');
    wait(ALL_READY);
    assert.equal(race.snapshot().clock, 0);
  });
}

test('while the friends count down, whoever leaves, goes to another app or to the menu calls it off', () => {
  let seed = 4;
  const race = new Race(0, 2, () => ++seed);
  const wait = (ticks: number) => { for (let i = 0; i < ticks; i++) race.tick(); };
  const ready = (...who: string[]) => who.forEach((name) => {
    race.setHere(name, 0, false);
    race.setReady(name, race.round, true);
  });
  for (const name of ['a', 'b']) race.join(name, `key-${name}`, name);
  const { mud } = race.snapshot();
  for (const stop of [() => race.setHere('b', 0, true), () => race.setReady('b', race.round, false)]) {
    ready('a', 'b');
    wait(ALL_READY - 5);
    assert.equal(race.running, true);
    stop();
    wait(1);
    assert.deepEqual([race.running, race.snapshot().mud], [false, mud], 'not the race it was');
    ready('a');
    wait(PATIENCE * 2);
    assert.equal(race.running, false, 'started without b');
  }
  ready('b');
  wait(1);
  assert.equal(race.snapshot().clock, -ALL_READY, 'the count did not begin again');
  race.leave('b');
  wait(1);
  assert.deepEqual([race.running, [...race.riders.keys()]], [false, ['a']]);
  race.join('c', '', 'c');
  ready('a', 'c');
  wait(ALL_READY + 2);
  assert.ok(race.snapshot().clock > 0);
  // Once it has begun, it goes on.
  race.setReady('a', race.round, false);
  race.setHere('c', -1, true);
  race.leave('c');
  wait(1);
  assert.equal(race.running, true);
});

test('when the host picks another road, everybody has to have that one', () => {
  const { race, wait } = room(2, 'a', 'b');
  race.setRoad('a', 1);
  for (const name of ['a', 'b']) race.setReady(name, race.round, true);
  for (const wrong of [0, '1', null, undefined, NaN]) race.setHere('b', wrong, false);
  race.setHere('a', 1, false);
  wait(10);
  assert.equal(race.running, false);
  race.setHere('b', 1, false);
  wait(1);
  assert.equal(race.running, true);
});

test('between races, half a room that is ready does not wait forever for the rest', () => {
  const { race, ready, wait } = room(2, 'a', 'b');
  race.start();
  race.over = true;
  wait(PATIENCE * 2);
  assert.equal(race.round, 1, 'nobody was ready');
  ready('a');
  wait(PATIENCE - 5);
  assert.equal(race.round, 1);
  wait(10);
  assert.equal(race.round, 2);
});

test('nobody moves on the start line or during the countdown', () => {
  const { race, ready, wait } = room(2, 'a', 'b');
  const cart = () => race.riders.get('a')!.cart;
  const before = { ...cart() };
  wait(60, ['a', 'b']);
  ready('a', 'b');
  wait(ALL_READY - 5, ['a', 'b']);
  assert.deepEqual({ x: cart().x, z: cart().z, speed: cart().speed }, { x: before.x, z: before.z, speed: 0 });
  wait(3 * TICK_RATE, ['a', 'b']);
  assert.ok(cart().speed > 3);
});

test('only the host changes the number of seats, never below who is here, never mid-race', () => {
  const { race, ready, wait } = room(4, 'a', 'b', 'c');
  race.setSeats('b', 3);
  assert.equal(race.seats, 4, 'a guest changed it');
  for (const wrong of [2, 11, 1, '3', null, NaN]) race.setSeats('a', wrong);
  assert.equal(race.seats, 4);
  race.setSeats('a', 10);
  assert.equal(race.snapshot().places, 10, 'the ground should be made for ten');
  ready('b', 'c');
  race.setSeats('a', 3);
  assert.equal(race.snapshot().places, 3);
  assert.equal(race.riders.get('b')!.ready, true, 'they would have to say so again');
  race.setHere('a', 0, false);
  race.setReady('a', race.round, true);
  wait(1);
  assert.equal(race.running, true, 'fewer seats should let the race start');
  race.setSeats('a', 4);
  assert.equal(race.seats, 3);
  race.leave('a');
  assert.equal(race.snapshot().host, 'b', 'the next friend becomes host');
});

test('whoever opened the room decides again once they are back, and finds it as they left it', () => {
  const { race } = room(2, 'a');
  race.setLaps('a', 1);
  // Sending the link cost them their connection, and the friend was faster.
  race.leave('a');
  race.join('b', 'key-b', 'b');
  assert.equal(race.snapshot().host, 'b');
  race.join('a again', 'key-a', 'a');
  assert.equal(race.snapshot().host, 'a again');
  assert.equal(race.snapshot().nextLaps, 1);
  race.setLaps('b', 3);
  assert.equal(race.snapshot().nextLaps, 1, 'the friend is still the host');
  race.setLaps('a again', 2);
  assert.equal(race.snapshot().nextLaps, 2);
});

test('places for the first race are drawn by lot, and nobody gets the same as another', () => {
  const drawn = (luck: () => number) => {
    const race = new Race(0, 10, undefined, undefined, luck);
    for (let i = 0; i < 10; i++) race.join(`friend ${i}`);
    race.leave('friend 3');
    race.join('a later one');
    return [...race.riders.values()].map((r) => r.place);
  };
  let n = 0;
  const places = drawn(() => (n = (n * 7 + 3) % 11));
  assert.deepEqual([...places].sort((a, b) => a - b), [...Array(10).keys()]);
  assert.notDeepEqual(places, drawn(() => 0));
});

test('somebody who leaves before the start gives up their seat', () => {
  const { race, wait } = room(2, 'a', 'b');
  race.leave('a');
  wait(1);
  assert.deepEqual([...race.riders.keys()], ['b']);
  assert.ok(race.join('c'));
});

test('the computer drives for somebody who drops out, until they are back in the same cart', () => {
  const { race, ready, wait } = room(2, 'a', 'b');
  ready('a', 'b');
  wait(10 * TICK_RATE, ['a', 'b']);
  race.leave('b');
  const cart = race.riders.get('b')!.cart;
  const lapTicks = cart.lapTicks;
  wait(10 * TICK_RATE, ['a']);
  assert.ok(cart.speed > 4 && !cart.offRoad && cart.lapTicks > lapTicks, 'the cart was left standing');
  assert.equal(race.running && !race.over, true);
  assert.ok(race.join('b again', 'key-b', 'b'));
  assert.equal(race.riders.size, 2);
  assert.equal(race.riders.get('b')!.session, 'b again');
  race.receive('b again', [packInput({ ...NO_INPUT, brake: 1 })]);
  for (let i = 0; i < 2 * TICK_RATE; i++) {
    race.receive('b again', [packInput({ ...NO_INPUT, brake: 1 })]);
    race.tick();
  }
  assert.ok(cart.speed < 1, 'the player is not back in control');
});

test('a player whose lost connection still lingers gets their cart back at once', () => {
  const { race, ready, wait } = room(2, 'a', 'b');
  ready('a', 'b');
  wait(1);
  assert.equal(race.join('stranger', 'another key'), false);
  assert.ok(race.join('a again', 'key-a'));
  race.leave('a');
  assert.equal(race.riders.get('a')!.session, 'a again', 'the late goodbye must not take the cart away');
});

test('friends race two laps and can race again, and the last one home gets the best place', () => {
  const { race, ready, wait, until } = room(2, 'a', 'b');
  ready('a', 'b');
  wait(1);
  // b dawdles, so a wins.
  wait(15 * TICK_RATE, ['a']);
  until('finished', () => race.over, ['a', 'b']);
  const { riders } = race.snapshot();
  assert.ok(riders.get('a')!.finish > 0 && riders.get('b')!.finish > riders.get('a')!.finish);
  wait(PATIENCE * 2);
  assert.equal(race.round, 1, 'nobody asked for another race');
  race.setReady('a', 0, true);
  assert.equal(race.riders.get('a')!.ready, false, 'that was about the round before');
  ready('a', 'b');
  wait(1);
  assert.equal(race.round, 2);
  assert.equal(race.over, false);
  for (const { cart } of race.riders.values()) assert.equal(cart.lap, 0);
  const third = room(3, 'a', 'b', 'c');
  third.ready('a', 'b', 'c');
  third.wait(1);
  third.wait(20 * TICK_RATE, ['c']);
  third.wait(10 * TICK_RATE, ['b', 'c']);
  third.until('over', () => third.race.over, ['a', 'b', 'c']);
  third.ready('a', 'b', 'c');
  third.wait(1);
  const order = [...third.race.riders].sort(([, one], [, other]) => byWorth(3).indexOf(one.place) - byWorth(3).indexOf(other.place)).map(([id]) => id);
  assert.deepEqual(order, ['a', 'b', 'c']);
});

test('one who never finishes cannot keep the others waiting', () => {
  const { race, ready, wait, until } = room(2, 'a', 'b');
  ready('a', 'b');
  wait(1);
  until('a finished', () => race.snapshot().riders.get('a')!.finish > 0, ['a']);
  wait(CLOSING - 10, ['a']);
  assert.equal(race.over, false);
  wait(20, ['a']);
  assert.equal(race.over, true);
});

test('the host chooses how many laps the next race has, and everybody drives that many', () => {
  const { race, ready, wait, until } = room(2, 'a', 'b');
  race.setLaps('b', 3);
  for (const wrong of [0, 4, 1.5, '1', null]) race.setLaps('a', wrong);
  assert.equal(race.snapshot().nextLaps, 2);
  race.setLaps('a', 1);
  ready('a', 'b');
  wait(1);
  assert.equal(race.snapshot().laps, 1);
  race.setLaps('a', 3);
  assert.equal(race.snapshot().nextLaps, 1, 'changed in the middle of a race');

  // The phone sees the same finish as the server.
  const view = new Prediction(track, 'a');
  view.receive(race.snapshot());
  assert.equal(view.heat.laps, 1);
  until('both finished', () => race.over, ['a', 'b']);
  assert.ok(race.snapshot().clock < 120 * TICK_RATE, 'one lap should not take this long');
  race.setLaps('a', 3);
  ready('a', 'b');
  wait(1);
  assert.equal(race.snapshot().laps, 3);
});

test('a new friend between races sends everybody to the start line', () => {
  const { race, ready, wait } = room(2, 'a', 'b');
  ready('a', 'b');
  wait(1);
  race.over = true;
  race.leave('b');
  assert.ok(race.join('c'));
  assert.equal(race.running, false);
  assert.deepEqual([...race.riders.keys()], ['a', 'c']);
});

test('on a slow connection the start signal comes just early enough to lose nothing', () => {
  const { race, ready } = room(2, 'a', 'b');
  const view = new Prediction(track, 'a');
  const go = { ...NO_INPUT, throttle: 1 };
  const delay = 6;
  const up: unknown[][] = [];
  const down: ReturnType<Race['snapshot']>[] = [];
  let worst = 0;
  for (let i = 0; i < 9 * TICK_RATE; i++) {
    if (i === 60) ready('a', 'b');
    if (up.length > delay) race.receive('a', up.shift());
    race.tick();
    down.push(race.snapshot());
    if (down.length > delay) {
      const was = view.self && view.self.cart.speed;
      const round = view.latest?.round;
      view.receive(down.shift()!);
      if (was !== undefined && round === view.latest!.round) worst = Math.max(worst, Math.abs(view.self!.cart.speed - was));
    }
    if (view.self) view.tick(go);
    up.push([packInput(go)]);
  }
  assert.ok(view.self!.cart.speed > 5);
  assert.ok(view.heat.clock > race.snapshot().clock, 'the phone should run ahead of the server');
  assert.ok(worst < 0.02, `corrected by ${worst} m/s`);
});

test('two friends who chose the same name can be told apart, also after one of them comes back', () => {
  const race = new Race(0, 3);
  const names = () => [...race.riders.values()].map((r) => r.name);
  race.join('a', 'key-a', 'লাবু');
  race.join('b', 'key-b', ' লাবু 🔥');
  assert.deepEqual(names(), ['লাবু', 'লাবু ২']);
  race.leave('a');
  race.join('a2', 'key-a', 'লাবু');
  race.rename('b', 'লাবু ২');
  assert.deepEqual(names().sort(), ['লাবু', 'লাবু ২']);
  race.rename('b', 'বাল');
  assert.ok(names().includes(''), 'a rude name is no name');
});

test('names are short, on one line, and never cut a Bangla letter in half', () => {
  assert.equal(cleanName('  Kalu\n\t mia  '), 'Kalu mia');
  assert.equal(cleanName(42), '');
  assert.equal(cleanName('🔥<b>লাবু</b>\u200b মিয়া🔥'), 'b লাবু b মিয়া');
  assert.equal(cleanName('x'.repeat(99)).length, 14);
  assert.equal(cleanName('কি'.repeat(20)), 'কি'.repeat(14));
  assert.ok(cleanName(`a${'\u0301'.repeat(150)}`).length <= 8);
});

test('friends know the weather before they choose a cart, and get both in the next race', () => {
  const weather = [0, 5, 0, 0];
  const race = new Race(0, 2, () => weather.shift()!);
  race.join('a', 'key-a', 'a', 2);
  race.join('b', 'key-b', 'b');
  const kinds = () => [...race.riders.values()].map(({ cart }) => cart.kind);
  assert.deepEqual(kinds(), [2, 0]);
  race.setKind('b', 3);
  assert.deepEqual(kinds(), [2, 3], 'not at once in the lobby');
  for (const wrong of [4, -1, 1.5, '1', null]) race.setKind('b', wrong);
  assert.deepEqual(kinds(), [2, 3]);
  assert.equal(race.snapshot().rain, false);

  race.start();
  assert.deepEqual([race.snapshot().mud, race.snapshot().rain], [0, true], 'the coming mud was not announced');
  race.setKind('a', 1);
  assert.deepEqual(kinds(), [2, 3], 'changed carts in the middle of a race');
  race.start();
  assert.deepEqual([race.snapshot().mud, race.snapshot().rain], [5, false]);
  assert.deepEqual(new Set(kinds()), new Set([1, 3]));
});

test('the host picks the first road, and whoever came last picks the next one', () => {
  const { race, ready, wait } = room(3, 'a', 'b', 'c');
  const roads = () => [race.snapshot().road, race.snapshot().nextRoad];
  const bank = ROADS[1].track;
  assert.equal(race.snapshot().picker, 'a');
  race.setRoad('b', 1);
  for (const wrong of [ROADS.length, -1, 0.5, '1', null, 'length']) race.setRoad('a', wrong);
  assert.deepEqual(roads(), [0, 0]);
  race.setRoad('a', 1);
  assert.deepEqual(roads(), [1, 1], 'not at once in the lobby');
  for (const { cart } of race.riders.values()) assert.ok(locate(bank, cart.x, cart.z).distance < bank.halfWidth, 'somebody was left behind on the other road');
  ready('a', 'b', 'c');
  wait(1);
  race.setRoad('a', 0);
  assert.deepEqual([...roads(), race.snapshot().picker], [1, 1, ''], 'changed in the middle of a race');

  // A phone that still shows the village follows. Only a drives to the end; c gets further than b.
  const view = new Prediction(track, 'a');
  view.receive(race.snapshot());
  assert.equal(view.track.length, bank.length);
  const go = (name: string) => race.receive(name, [packInput(autopilot(bank, race.riders.get(name)!.cart))]);
  for (let i = 0; !race.over; i++) {
    assert.ok(i < 400 * TICK_RATE, 'never over');
    go('a');
    if (i < 30 * TICK_RATE) go('c');
    race.tick();
  }
  assert.equal(race.snapshot().picker, 'b');
  race.setRoad('a', 0);
  assert.deepEqual(roads(), [1, 1], 'the host has no say any more');
  race.setRoad('b', 0);
  assert.deepEqual(roads(), [1, 0], 'the results should stay where they are');
  race.leave('b');
  assert.equal(race.snapshot().picker, 'c', 'somebody who left cannot pick');
  assert.ok(race.join('b again', 'key-b', 'b'));
  ready('a', 'b again', 'c');
  wait(1);
  assert.deepEqual(roads(), [0, 0]);
  for (const { cart } of race.riders.values()) assert.ok(locate(track, cart.x, cart.z).distance < track.halfWidth);
});

for (const road of [1, 2]) test(`rain waits for the village road: ${ROADS[road].name}`, () => {
  const race = new Race(road, 2, () => 5);
  race.join('a', 'key-a', 'a');
  race.join('b', 'key-b', 'b');
  assert.deepEqual([race.snapshot().mud, race.snapshot().rain], [0, false]);
  race.setRoad('a', 0);
  assert.equal(race.snapshot().rain, true);
  race.start();
  assert.deepEqual([race.snapshot().road, race.snapshot().mud], [0, 5]);
});

test('the winner starts the next race in flowers, the last one in a pot, and wins are kept through a lost connection', () => {
  const { race, ready, until, wait } = room(2, 'a', 'b');
  const seen = (name: string) => [...race.snapshot().riders.values()].find((r) => r.name === name)!;
  ready('a', 'b');
  until('started', () => race.running);
  assert.deepEqual([seen('a').prize, seen('b').prize], [0, 0]);
  // Only a drives; b stays at the line until the time is up.
  until('over', () => race.over, ['a']);
  assert.deepEqual([seen('a').wins, seen('b').wins], [1, 0]);
  ready('a', 'b');
  wait(1);
  assert.deepEqual([seen('a').prize, seen('b').prize], [GARLAND, POT]);
  race.leave('a');
  assert.ok(race.join('a-again', 'key-a', 'a'));
  assert.equal(seen('a').wins, 1);
  assert.equal(seen('a').prize, GARLAND);
});

test('a room passes on what everybody wears, but nothing that cannot be drawn', () => {
  const { race } = room(2, 'a');
  race.join('b', 'key-b', 'b', 0, 3);
  const looks = () => [...race.snapshot().riders.values()].map((r) => r.look);
  assert.deepEqual(looks(), [0, 3]);
  race.setLook('a', 9);
  assert.deepEqual(looks(), [9, 3]);
  for (const bad of [7, -1, 99999, '1', null, { look: 1 }]) race.setLook('a', bad);
  assert.deepEqual(looks(), [0, 3]);
});
