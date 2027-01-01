import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot } from '../sim/autopilot.ts';
import { createCart, NO_INPUT, TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import { feedLine } from '../sim/fair.ts';
import { Heat, progress, raceStep, raceTogether } from '../sim/heat.ts';
import { place } from '../sim/autopilot.ts';
import { firmLine, FORD, onBridge } from '../sim/river.ts';
import { CHARACTERS, headStart, Rival, TOP_LEVEL, WAVE } from '../sim/rivals.ts';
import { locate, ROADS, track } from '../sim/track.ts';
import { GARLAND, POT, prizeNow, prizes } from './attire.ts';
import { ComputerRace, nextLevel } from './computerRace.ts';

const GO: CartInput = { ...NO_INPUT, throttle: 1, urge: true };

function run(level: number, drive: (cart: CartState) => CartInput, each?: (race: ComputerRace) => void, form = level) {
  const race = new ComputerRace({ road: 0, level, form, mud: 0 });
  while (race.heat.finished.size < race.riders.size) {
    race.tick(drive(race.self!.cart));
    each?.(race);
    assert.ok(race.heat.clock < 300 * TICK_RATE, 'somebody never finished');
  }
  return race;
}

const seconds = (race: ComputerRace, id: string) => race.heat.finished.get(id)! / TICK_RATE;

test('nobody moves before the start signal, however hard they urge', () => {
  const race = new ComputerRace({ road: 0, level: 1, form: 1, mud: 0 });
  // Everything but the moment of the call, which is what they are holding back for.
  const still = () => JSON.stringify([...race.riders.values()].map(({ cart }) => ({ ...cart, called: 0 })));
  const grid = still();
  const counts = new Set<number>();
  while (!race.heat.started) {
    counts.add(race.heat.count);
    race.tick(GO);
    assert.equal(still(), grid);
  }
  assert.deepEqual([...counts], [4, 3, 2, 1]);
  for (let i = 0; i < TICK_RATE; i++) race.tick(GO);
  for (const { cart } of race.riders.values()) assert.ok(cart.speed > 2);
});

test('everybody starts level with the player', () => {
  for (const road of ROADS.keys()) {
    const { riders, track: { samples: [s] } } = new ComputerRace({ road, level: 1, form: 1, mud: 0 });
    for (const [id, { cart }] of riders) assert.ok(Math.abs((cart.x - s.x) * s.tx + (cart.z - s.z) * s.tz + 4.5) < 1e-9, `road ${road}: ${id}`);
  }
});

test('rivals finish, never drive through each other, and leave the road only when shoved', () => {
  for (const level of [1, 4, 7, TOP_LEVEL]) {
    let overlap = 0;
    const shoved = new Map<CartState, number>();
    const race = run(level, (cart) => autopilot(track, cart), ({ riders, selfId, heat }) => {
      const rivals = [...riders].filter(([id]) => id !== selfId).map(([, { cart }]) => cart);
      rivals.forEach((cart, i) => {
        if (cart.jolt > 0.05) shoved.set(cart, heat.clock);
        assert.ok(!cart.offRoad || heat.clock - (shoved.get(cart) ?? -Infinity) < 3 * TICK_RATE, `off the road on level ${level}`);
        for (const other of rivals.slice(i + 1)) if (Math.hypot(cart.x - other.x, cart.z - other.z) < 2) overlap++;
      });
      assert.equal(new Set(heat.order()).size, riders.size);
    });
    assert.ok(overlap < TICK_RATE, `overlapped for ${overlap} ticks on level ${level}`);
    for (const { cart } of race.riders.values()) assert.ok(cart.lap > race.heat.laps);
  }
});

test('after rain the rivals find their way round most of the mud', () => {
  for (const mud of [5, 77]) {
    const race = new ComputerRace({ road: 0, level: 5, form: mud, mud });
    const shoved = new Map<CartState, number>();
    let [wet, all] = [0, 0];
    while (race.heat.finished.size < 3) {
      race.tick(NO_INPUT);
      for (const [id, { cart }] of race.riders) {
        if (id === race.selfId || cart.lap > race.heat.laps) continue;
        all++;
        if (cart.mud > 0.3) wet++;
        if (cart.jolt > 0.05) shoved.set(cart, race.heat.clock);
        assert.ok(!cart.offRoad || race.heat.clock - (shoved.get(cart) ?? -Infinity) < 3 * TICK_RATE, `${id} left the road`);
      }
      assert.ok(race.heat.clock < 300 * TICK_RATE, 'somebody never finished');
    }
    assert.ok(wet / all < 0.08, `${((wet / all) * 100).toFixed(1)}% of the time in mud`);
  }
});

test('on the river bank the rivals keep to the firm track, and take turns on the bridge', (t) => {
  const { track: bank } = ROADS[1];
  for (const level of [1, 5, TOP_LEVEL]) {
    const race = new ComputerRace({ road: 1, level, form: level, mud: 0 });
    const bridged = new Set<string>();
    const shoved = new Map<CartState, number>();
    let [soft, all] = [0, 0];
    while (race.heat.finished.size < 3) {
      race.tick(NO_INPUT);
      for (const [id, { cart }] of race.riders) {
        if (id === race.selfId || cart.lap > race.heat.laps) continue;
        const { along, side } = place(bank, cart);
        all++;
        if (cart.mud > 0.3 && Math.abs(along - FORD.along) > 15) soft++;
        if (onBridge(along, side)) bridged.add(id);
        if (cart.jolt > 0.05) shoved.set(cart, race.heat.clock);
        assert.ok(!cart.offRoad || race.heat.clock - (shoved.get(cart) ?? -Infinity) < 3 * TICK_RATE, `${id} left the road`);
      }
      assert.ok(race.heat.clock < 300 * TICK_RATE, 'somebody never finished');
    }
    t.diagnostic(`level ${level}: ${((soft / all) * 100).toFixed(1)}% of the time in deep sand, ${bridged.size} over the bridge, first after ${(Math.min(...race.heat.finished.values()) / TICK_RATE).toFixed(1)}s`);
    assert.ok(soft / all < 0.12);
    assert.ok(bridged.size >= 2);
  }
});

test('on the river too a good driver wins the first race, and the best rivals are a match', () => {
  const { track: bank } = ROADS[1];
  const race = (level: number, form: number) => {
    const heat = new ComputerRace({ road: 1, level, form, mud: 0 });
    // Somebody who has to go round the others, because the firm track is narrow and they start in front.
    const driver = new Rival({ ...CHARACTERS[1], effort: ROADS.map(() => [1, 1] as const) }, TOP_LEVEL, 1, () => 0.5);
    while (heat.heat.finished.size < 4) {
      const { cart } = heat.self!;
      const others = [...heat.riders.values()].filter((rider) => rider !== heat.self).map((rider) => rider.cart);
      heat.tick(heat.heat.started ? driver.drive(bank, cart, others, 1) : NO_INPUT);
      assert.ok(heat.heat.clock < 300 * TICK_RATE, 'never finished');
    }
    return heat;
  };
  assert.equal(race(1, 3).heat.order()[0], 'you');
  for (const form of [1, 4]) {
    const top = race(TOP_LEVEL, form);
    const rivals = ['kalu', 'jomidar', 'rahim'].map((id) => seconds(top, id));
    assert.ok(Math.abs(Math.min(...rivals) - seconds(top, 'you')) < 9, `${rivals} against ${seconds(top, 'you')}`);
  }
});

test('at the fair the rivals go for the food, share it out, and stay on the road', (t) => {
  const { track: fair } = ROADS[2];
  for (const level of [1, 5, TOP_LEVEL]) {
    const race = new ComputerRace({ road: 2, level, form: level, mud: 0 });
    const shoved = new Map<CartState, number>();
    const eaten = new Map<string, Set<number>>();
    while (race.heat.finished.size < 3) {
      race.tick(NO_INPUT);
      for (const [id, { cart }] of race.riders) {
        if (id === race.selfId || cart.lap > race.heat.laps) continue;
        if (cart.ate) eaten.set(id, (eaten.get(id) ?? new Set()).add(cart.ate));
        if (cart.jolt > 0.05) shoved.set(cart, race.heat.clock);
        assert.ok(!cart.offRoad || race.heat.clock - (shoved.get(cart) ?? -Infinity) < 3 * TICK_RATE, `${id} left the road on level ${level}`);
      }
      assert.ok(race.heat.clock < 200 * TICK_RATE, 'somebody never finished');
    }
    const each = [...eaten.values()].map(({ size }) => size);
    t.diagnostic(`level ${level}: ${each} of ${fair.treats!.length} bundles, first after ${(Math.min(...race.heat.finished.values()) / TICK_RATE).toFixed(1)}s`);
    assert.equal(each.length, 3, 'everybody gets something');
  }
  // Without anybody who snatches it from them.
  const alone = (character: (typeof CHARACTERS)[number], level: number) => {
    const cart = createCart(fair, 0, character.kind);
    const rival = new Rival(character, level, 2, () => 0.5);
    const eaten = new Set<number>();
    for (let clock = 0; cart.lap <= 1; clock++) {
      raceStep(cart, rival.drive(fair, cart, [], 1), clock, fair, 1);
      raceTogether(fair, [cart], clock, 1);
      if (cart.ate) eaten.add(cart.ate);
      assert.ok(clock < 200 * TICK_RATE, 'never finished');
    }
    return eaten.size;
  };
  for (const character of CHARACTERS) assert.ok(alone(character, TOP_LEVEL) > alone(character, 1), `${character.id} gets hungrier with the level`);
});

test('at the fair too a good driver wins the first race, and the best rivals are a match', () => {
  const { track: fair } = ROADS[2];
  const race = (level: number) => {
    const heat = new ComputerRace({ road: 2, level, form: 3, mud: 0 });
    while (heat.heat.finished.size < 4) {
      const { cart } = heat.self!;
      heat.tick(autopilot(fair, cart, 'smart', { side: feedLine(fair, place(fair, cart).along, 0, () => true), effort: 1 }));
      assert.ok(heat.heat.clock < 200 * TICK_RATE, 'never finished');
    }
    return heat;
  };
  assert.equal(race(1).heat.order()[0], 'you');
  const top = race(TOP_LEVEL);
  const rivals = ['kalu', 'jomidar', 'rahim'].map((id) => seconds(top, id));
  assert.ok(Math.abs(Math.min(...rivals) - seconds(top, 'you')) < 6, `${rivals} against ${seconds(top, 'you')}`);
});

test('pacing the oxen wins the first race; only trotting does not', () => {
  assert.equal(run(1, (cart) => autopilot(track, cart, 'smart')).heat.order()[0], 'you');
  assert.notEqual(run(1, (cart) => autopilot(track, cart, 'never')).heat.order()[0], 'you');
});

test('rivals get faster with the level, but never faster than good driving allows', (t) => {
  const best = [1, 4, 7, TOP_LEVEL].map((level) => {
    // Their form differs from day to day, so this looks at a few races.
    const races = [1, 2, 3].map((form) => run(level, (cart) => autopilot(track, cart, 'smart'), undefined, form));
    const times = races.map((race) => Math.min(...['kalu', 'jomidar', 'rahim'].map((id) => seconds(race, id))));
    t.diagnostic(`level ${level}: best rival ${times.map((time) => time.toFixed(1)).join('s, ')}s`);
    // On an empty road and with a flying start, the best the autopilot can do in one lap from the player's place is 80 seconds.
    assert.ok(Math.min(...times) > 80);
    return times.reduce((a, b) => a + b) / times.length;
  });
  best.slice(1).forEach((time, i) => assert.ok(time < best[i] - 2, `${best}`));
});

test('the player cannot slow the rivals down by waiting: their pace does not depend on the player', () => {
  // Beside him at the start he may be in somebody's way, now to their good and now to their harm.
  const pace = (drive: (cart: CartState) => CartInput) => {
    const races = [1, 2, 3, 4, 5, 6].map((form) => run(6, drive, undefined, form));
    return races.flatMap((race) => CHARACTERS.map(({ id }) => seconds(race, id))).reduce((a, b) => a + b) / (races.length * CHARACTERS.length);
  };
  const [waiting, racing] = [pace((cart) => ({ ...autopilot(track, cart, 'never'), throttle: 0.75 })), pace((cart) => autopilot(track, cart, 'never'))];
  assert.ok(Math.abs(waiting - racing) < 1, `${waiting} ${racing}`);
});

test('places follow the distance driven, and then the order of finishing', () => {
  const race = run(2, (cart) => autopilot(track, cart), ({ heat, riders }) => {
    const order = heat.order();
    const racing = order.filter((id) => !heat.finished.has(id)).map((id) => progress(track, riders.get(id)!.cart));
    assert.deepEqual(racing, [...racing].sort((a, b) => b - a));
    assert.deepEqual(order.slice(0, heat.finished.size), [...heat.finished.keys()]);
  });
  const [first, second] = race.heat.order();
  assert.equal(race.heat.gap(first, second), race.heat.finished.get(second)! - race.heat.finished.get(first)!);
});

test('two who cross the line in the same tick keep their places, however fast they walk on', () => {
  const [{ x, z, tx, tz }] = track.samples;
  const carts = new Map(['a', 'b'].map((id) => [id, { cart: { ...createCart(track), lap: 2, nextCheckpoint: 1 } }]));
  const past = (id: string, metres: number) => Object.assign(carts.get(id)!.cart, { x: x + tx * metres, z: z + tz * metres });
  const heat = new Heat(track, carts, 1);
  past('a', 0.1);
  past('b', 0.2);
  heat.tick(carts);
  assert.deepEqual(heat.order(), ['b', 'a']);
  past('a', 3);
  heat.tick(carts);
  assert.deepEqual(heat.order(), ['b', 'a']);
  assert.ok(heat.finished.get('b')! < heat.finished.get('a')!, 'the times alone tell everybody who was first');
});

test('the gap on the road is the time until the cart behind reaches the same spot', () => {
  const race = new ComputerRace({ road: 0, level: 1, form: 1, mud: 0 });
  assert.equal(race.heat.gap('kalu', 'you'), null);
  while (race.heat.clock < 20 * TICK_RATE) race.tick(NO_INPUT);
  assert.equal(race.heat.gap('kalu', 'you'), null, 'the player never left the grid');
  const [first, , third] = race.heat.order();
  const gap = race.heat.gap(first, third)! / TICK_RATE;
  assert.ok(gap > 0.5 && gap < 15, `${gap}`);
});

test('winning raises the level, being left behind lowers it, within limits', () => {
  assert.deepEqual([1, 2, 3, 4].map((place) => nextLevel(5, place, 4, 0, true)), [6, 5, 4, 3]);
  assert.deepEqual([2, 4, 7, 10, 60].map((lead) => nextLevel(3, 1, 4, lead * TICK_RATE, false)), [4, 5, 6, 7, 7], 'the easier the win, the harder the next race');
  assert.deepEqual([2, 4, 60].map((late) => nextLevel(5, 2, 4, -late * TICK_RATE, true)), [5, 4, 4], 'a close second gets the same rivals again');
  assert.equal(nextLevel(TOP_LEVEL - 1, 1, 4, 60 * TICK_RATE, false), TOP_LEVEL, 'nobody jumps over the top');
  assert.equal(nextLevel(1, 4, 4, -60 * TICK_RATE, true), 1);
});

test('above the top every win is one level more, and a lost race waits to be won', () => {
  for (const level of [TOP_LEVEL, 11, 37, 400]) assert.equal(nextLevel(level, 1, 4, 60 * TICK_RATE, false), level + 1);
  for (const place of [2, 3, 4]) assert.deepEqual([true, false].map((again) => nextLevel(13, place, 4, -60 * TICK_RATE, again)), [13, 12], 'until nobody wants it again');
});

test('above the top the rivals start ahead, all of them by what the level says, and nobody else moves', () => {
  for (const [road, { track: way }] of ROADS.entries()) {
    const start = (level: number) => new Map([...new ComputerRace({ road, level, form: 3, mud: 0 }).riders].map(([id, { cart }]) => [id, progress(way, cart)]));
    const usual = start(TOP_LEVEL);
    for (const level of [11, 12, 13, 14, 17, 19, 300]) {
      const ahead = headStart(road, level);
      assert.ok(ahead > 0);
      if (level > 16) assert.equal(headStart(road, level + WAVE), ahead, 'the same ones come again, so that no level is impossible');
      for (const [id, metres] of start(level)) assert.ok(Math.abs(metres - usual.get(id)! - (id === 'you' ? 0 : ahead)) < 0.2, `road ${road}, level ${level}, ${id}`);
    }
  }
});

test('in the village the head starts grow for a while, as oxen can be won there', () => {
  const metres = (road: number) => Array.from({ length: 12 }, (_, i) => headStart(road, 11 + i));
  assert.deepEqual(metres(0), [4, 8, 12, 8, 12, 16, 12, 16, 20, 12, 16, 20]);
  assert.deepEqual(metres(1), [10, 12, 14, 10, 12, 14, 10, 12, 14, 10, 12, 14]);
});

test('whoever starts beyond the line has one lap to go like everybody else', () => {
  for (const [road, { track: way }] of ROADS.entries()) {
    const race = new ComputerRace({ road, level: 13, form: 3, mud: 0 });
    while (race.heat.finished.size < 3) {
      race.tick(NO_INPUT);
      for (const [id, { cart }] of race.riders) if (id !== 'you' && !race.heat.finished.has(id)) assert.ok(progress(way, cart) <= way.length + 0.5);
    }
    assert.ok(Math.min(...race.heat.finished.values()) > 45 * TICK_RATE);
  }
});

test('every rival has his own way: one is quick away and tires, one saves breath for the end', () => {
  for (const [road, { track: way }] of ROADS.entries()) {
    const race = new ComputerRace({ road, level: 4, form: 4, mud: 0 });
    const winded = new Set<string>();
    const saved = new Map(CHARACTERS.map(({ id }) => [id, 1]));
    let leader = '';
    while (race.heat.finished.size < 3) {
      race.tick(NO_INPUT);
      if (race.heat.clock === 8 * TICK_RATE) [leader] = race.heat.order();
      for (const [id, { cart }] of race.riders) {
        if (id === race.selfId || cart.lap > 1) continue;
        if (cart.winded) winded.add(id);
        if (cart.lap && place(way, cart).along < way.length * 0.7) saved.set(id, Math.min(saved.get(id)!, cart.stamina));
      }
      assert.ok(race.heat.clock < 300 * TICK_RATE, 'somebody never finished');
    }
    assert.equal(leader, 'kalu');
    assert.deepEqual([...winded], ['kalu'], `out of breath on road ${road}`);
    assert.ok(saved.get('rahim')! > 0.25 && saved.get('jomidar')! < 0.15, `${[...saved]}`);
  }
});

test('on every road each of the rivals wins now and then', (t) => {
  for (const road of ROADS.keys()) {
    const winners = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((level) => {
      const race = new ComputerRace({ road, level, form: level * 7, mud: 0 });
      const first = () => [...race.heat.finished.keys()].find((id) => id !== 'you');
      while (!first()) {
        const { cart } = race.self!;
        const ahead = (locate(race.track, cart.x, cart.z).along + 9) % race.track.length;
        race.tick(autopilot(race.track, cart, 'smart', { side: race.track.bank ? firmLine(race.track, ahead) : 1, effort: 0.9 }));
        assert.ok(race.heat.clock < 300 * TICK_RATE, 'nobody finished');
      }
      return first();
    });
    t.diagnostic(`road ${road}: ${winners}`);
    assert.equal(new Set(winners).size, 3, `${winners}`);
  }
});

test('the flowers go to the winner at the finish line; the pot stays on until the next race', () => {
  const race = run(1, (cart) => autopilot(track, cart));
  const order = race.heat.order();
  assert.deepEqual([...prizes(race.heat)], [[order[0], GARLAND], [order.at(-1)!, POT]]);
  const next = new ComputerRace({ road: 0, level: 1, form: 2, mud: 0 });
  assert.equal(prizes(next.heat).size, 0, 'a race nobody has finished leaves nothing');
  assert.equal(prizeNow(next.heat, order[0], GARLAND), GARLAND);
  assert.equal(prizeNow(race.heat, order[0], POT), GARLAND);
  assert.equal(prizeNow(race.heat, order[1], GARLAND), 0);
  assert.equal(prizeNow(race.heat, order[2], POT), POT);
});
