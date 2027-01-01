import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autopilot } from '../sim/autopilot.ts';
import { NO_INPUT, TICK_RATE, type CartInput } from '../sim/cart.ts';
import { firmLine } from '../sim/river.ts';
import { locate, ROADS, track } from '../sim/track.ts';
import { Prediction } from './prediction.ts';
import { packInput, TICKS_PER_SNAPSHOT, unpackInput } from './protocol.ts';
import { Race } from './race.ts';

/** Delivers messages in order after a varying delay, like a WebSocket. Times are in ticks. */
class Wire<T> {
  private items: { due: number; value: T }[] = [];
  private lastDue = 0;
  send(value: T, now: number, delay: number): void {
    this.lastDue = Math.max(this.lastDue, now + delay);
    this.items.push({ due: this.lastDue, value });
  }
  take(now: number): T[] {
    const ready = this.items.filter((i) => i.due <= now);
    this.items = this.items.filter((i) => i.due > now);
    return ready.map((i) => i.value);
  }
}

interface Setup {
  /** Round trip in ms, per rider. */
  ping: number[];
  /** Extra random delay each way, in ms. */
  jitter: number;
  /** Which of the ROADS. */
  road?: number;
  /** Seed of the mud on the road. */
  mud?: number;
  /** Everybody wants the same line, so they keep bumping. */
  crowded?: boolean;
}

/** Runs a server and its clients in simulated time. */
function simulate({ ping, jitter, road = 0, mud = 0, crowded = false }: Setup) {
  const { track } = ROADS[road];
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const ticks = (ms: number) => (ms * TICK_RATE) / 1000;
  const race = new Race(road, 4, () => mud);
  /** Metres right of the firm track, or of the middle of the village road. */
  const line = (cart: { x: number; z: number }, side: number) => side + (track.bank ? firmLine(track, (locate(track, cart.x, cart.z).along + 9) % track.length) : 0);
  const clients = ping.map((ms, i) => {
    const id = `r${i}`;
    // Everybody in another cart.
    race.join(id, '', '', i + 1);
    return {
      id, delay: ticks(ms / 2), extra: 0, frozen: false,
      view: new Prediction(track, id), up: new Wire<unknown>(), down: new Wire<ReturnType<Race['snapshot']>>(),
      // On the side where they start, so that nobody gets in the way of the other.
      ride: (p: Prediction): CartInput => (p.self ? autopilot(track, p.self.cart, 'smart', { side: line(p.self.cart, crowded ? 0 : i % 2 ? 2 : -2), effort: 1 }) : NO_INPUT),
      worst: { own: 0, others: 0 },
    };
  });
  race.start(0);
  let now = 0;
  const run = (seconds: number, eachTick?: (now: number) => void) => {
    for (const end = now + seconds * TICK_RATE; now < end; now++) {
      for (const c of clients) for (const m of c.up.take(now)) race.receive(c.id, m);
      race.tick();
      const snapshot = now % TICKS_PER_SNAPSHOT === 0 ? race.snapshot() : null;
      for (const c of clients) {
        const lag = () => c.delay + c.extra + random() * ticks(jitter);
        if (snapshot) c.down.send(snapshot, now, lag());
        for (const s of c.down.take(now)) {
          const before = new Map([...c.view.riders].map(([id, r]) => [id, { ...r.cart }]));
          c.view.receive(s);
          for (const [id, r] of c.view.riders) {
            const was = before.get(id);
            const error = was ? Math.hypot(r.cart.x - was.x, r.cart.z - was.z) : 0;
            const kind = id === c.id ? 'own' : 'others';
            c.worst[kind] = Math.max(c.worst[kind], error);
          }
        }
        if (c.frozen) continue;
        const input = c.ride(c.view);
        c.view.tick(input);
        c.up.send([packInput(input)], now, lag());
      }
      eachTick?.(now);
    }
  };
  const clearWorst = () => clients.forEach((c) => (c.worst = { own: 0, others: 0 }));
  return { race, clients, run, clearWorst };
}

const along = (cart: { x: number; z: number; lap: number }) => locate(track, cart.x, cart.z).along;
/** Metres the first cart is ahead of the second. */
function gap(a: Parameters<typeof along>[0], b: Parameters<typeof along>[0]): number {
  const d = along(a) - along(b);
  return d - Math.round(d / track.length) * track.length;
}

test('on a steady connection your own cart is never corrected', () => {
  for (const ping of [0, 50, 150, 300]) {
    const sim = simulate({ ping: [ping, ping], jitter: 0 });
    sim.run(4);
    sim.clearWorst();
    sim.run(40);
    assert.ok(sim.clients[0].worst.own < 1e-6, `${ping}ms: corrected by ${sim.clients[0].worst.own}m`);
  }
});

test('nor is it on a muddy road: every phone has the same mud as the server', () => {
  const sim = simulate({ ping: [150, 80], jitter: 0, mud: 5 });
  sim.run(4);
  sim.clearWorst();
  let deepest = 0;
  sim.run(30, () => (deepest = Math.max(deepest, sim.clients[0].view.self!.cart.mud)));
  assert.ok(deepest > 0.5, 'never drove through any');
  for (const c of sim.clients) assert.ok(c.worst.own < 1e-6, `corrected by ${c.worst.own}m`);
});

test('nor is it on the river bank, through sand, wind and the channel', () => {
  const sim = simulate({ ping: [150, 80], jitter: 0, road: 1 });
  sim.run(4);
  sim.clearWorst();
  const seen = new Set<string>();
  sim.run(105, () => {
    const { mud } = sim.clients[0].view.self!.cart;
    seen.add(mud > 0.8 ? 'water' : mud > 0.4 ? 'sand' : mud > 0 ? 'edge' : 'firm');
  });
  assert.deepEqual([...seen].sort(), ['edge', 'firm', 'sand', 'water']);
  for (const c of sim.clients) assert.ok(c.worst.own < 1e-6, `corrected by ${c.worst.own}m`);
});

test('nor is it at the fair, where the oxen are fed on the way', () => {
  const sim = simulate({ ping: [150, 80], jitter: 0, road: 2 });
  sim.run(4);
  sim.clearWorst();
  sim.run(50);
  for (const { view, worst } of sim.clients) {
    assert.ok(view.self!.cart.ate > 0, 'never got any food');
    assert.ok(worst.own < 1e-6, `corrected by ${worst.own}m`);
  }
});

test('carts that bump are put right gently, and end up where the server has them', (t) => {
  const sim = simulate({ ping: [120, 60, 90], jitter: 20, crowded: true });
  let hits = 0;
  let calm = true;
  sim.run(4);
  sim.clearWorst();
  sim.run(60, () => {
    const hit = [...sim.race.riders.values()].some(({ cart }) => cart.jolt > 0.15);
    if (hit && calm) hits++;
    calm = !hit;
  });
  const worst = Math.max(...sim.clients.map((c) => c.worst.own));
  t.diagnostic(`${hits} hard bumps in a minute, own cart corrected by at most ${worst.toFixed(2)}m`);
  assert.ok(hits > 3, 'they never met');
  assert.ok(worst < 2.5);
});

test('a jittery 150 ms connection still rides a clean lap with small corrections', (t) => {
  const sim = simulate({ ping: [150, 150], jitter: 40 });
  sim.run(4);
  sim.clearWorst();
  sim.run(95);
  for (const c of sim.clients) {
    t.diagnostic(`worst correction: own ${c.worst.own.toFixed(2)}m, other rider ${c.worst.others.toFixed(2)}m`);
    assert.ok(c.worst.own < 2.5);
    assert.ok(c.worst.others < 4);
    assert.ok(sim.race.riders.get(c.id)!.cart.lap >= 2);
  }
});

test('riders on different connections see the same gap as the server', (t) => {
  const sim = simulate({ ping: [40, 200], jitter: 10 });
  // The second rider sets off late, to open up a gap.
  const ride = sim.clients[1].ride;
  sim.clients[1].ride = () => NO_INPUT;
  sim.run(1);
  sim.clients[1].ride = ride;
  sim.run(5);
  const truth: number[] = [];
  const seen: number[][] = [[], []];
  sim.run(20, () => {
    truth.push(gap(sim.race.riders.get('r0')!.cart, sim.race.riders.get('r1')!.cart));
    sim.clients.forEach((c, i) => seen[i].push(gap(c.view.riders.get('r0')!.cart, c.view.riders.get('r1')!.cart)));
  });
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  t.diagnostic(`average gap: server ${mean(truth).toFixed(2)}m, seen ${seen.map((s) => mean(s).toFixed(2) + 'm').join(' and ')}`);
  for (const s of seen) assert.ok(Math.abs(mean(s) - mean(truth)) < 1);
});

test('controls recover within three seconds of a one-second network freeze', () => {
  const sim = simulate({ ping: [80, 80], jitter: 5 });
  sim.run(6);
  sim.clients[0].extra = TICK_RATE;
  sim.run(1);
  sim.clients[0].extra = 0;
  sim.run(3);
  sim.clearWorst();
  sim.run(10);
  assert.ok(sim.clients[0].worst.own < 2.5, `still corrected by ${sim.clients[0].worst.own}m`);
});

test('a connection that gets permanently slower settles again', () => {
  const sim = simulate({ ping: [40, 40], jitter: 0 });
  sim.run(6);
  sim.clients[0].delay += 6;
  sim.run(4);
  sim.clearWorst();
  sim.run(20);
  assert.ok(sim.clients[0].worst.own < 0.01, `still corrected by ${sim.clients[0].worst.own}m`);
});

test('a rider who stops sending coasts to a halt, then can ride again', () => {
  const sim = simulate({ ping: [60, 60], jitter: 5 });
  sim.run(6);
  sim.clients[0].frozen = true;
  sim.run(40);
  assert.equal(sim.race.riders.get('r0')!.cart.speed, 0);
  sim.clients[0].frozen = false;
  sim.run(5);
  sim.clearWorst();
  sim.run(10);
  assert.ok(sim.race.riders.get('r0')!.cart.speed > 4);
  assert.ok(sim.clients[0].worst.own < 2.5);
});

test('sending inputs faster than real time does not make a cart faster', () => {
  const go = packInput({ ...NO_INPUT, throttle: 1 });
  const ride = (inputsPerTick: number) => {
    const race = new Race();
    race.join('a');
    race.start(0);
    for (let i = 0; i < 4 * TICK_RATE; i++) {
      race.receive('a', Array(inputsPerTick).fill(go));
      race.tick();
    }
    return race.riders.get('a')!.cart;
  };
  assert.deepEqual(ride(3), ride(1));
});

test('a reset is not lost when its input arrives late', () => {
  const race = new Race();
  race.join('a');
  race.start(0);
  const go = packInput({ ...NO_INPUT, throttle: 1 });
  for (let i = 0; i < 120; i++) {
    race.receive('a', [go]);
    race.tick();
  }
  for (let i = 0; i < 5; i++) race.tick();
  race.receive('a', [packInput({ ...NO_INPUT, reset: true })]);
  race.tick();
  assert.ok(race.riders.get('a')!.cart.speed < 1);
});

test('malformed input is made harmless', () => {
  assert.deepEqual(unpackInput([NaN, 99, -99, 'x']), { throttle: 0, brake: 1, steer: -1, urge: false, reset: false });
  assert.deepEqual(unpackInput('junk'), NO_INPUT);
  const race = new Race();
  race.join('a');
  race.start(0);
  for (const junk of [null, 5, 'x', {}, [null], [[{}, [], 'a']]]) race.receive('a', junk);
  race.receive('nobody', [[1, 0, 0, 0]]);
  for (let i = 0; i < 60; i++) race.tick();
  assert.ok(Number.isFinite(race.riders.get('a')!.cart.x));
});

test('riders appear and disappear with the server state', () => {
  const race = new Race();
  const view = new Prediction(track, 'a');
  race.join('a');
  race.join('b');
  view.receive(race.snapshot());
  assert.equal(view.riders.size, 2);
  race.leave('b');
  view.receive(race.snapshot());
  assert.deepEqual([...view.riders.keys()], ['a']);
  race.join('c');
  assert.equal(race.riders.get('c')!.slot, 1);
});
