import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComputerRace } from '../net/computerRace.ts';
import { autopilot } from '../sim/autopilot.ts';
import { NO_INPUT, TICK_RATE } from '../sim/cart.ts';
import { feedLine } from '../sim/fair.ts';
import { firmLine } from '../sim/river.ts';
import { ROADS } from '../sim/track.ts';
import { createStory, look, tension, type Moment, type Scene } from './moments.ts';

/** In front, with nobody near, in the middle of a race of 90 seconds. */
const CALM: Scene = { clock: 40, at: 0, of: 4, share: 0.44, left: 50, ahead: Infinity, behind: 6, lag: 0 };

/** What is told while this goes on for so many seconds. */
function tell(story: ReturnType<typeof createStory>, scene: Partial<Scene>, seconds = 1): Moment[] {
  const all: Moment[] = [];
  for (let i = 0; i < seconds * 10; i++) {
    const moment = story.next({ ...CALM, ...scene, clock: (scene.clock ?? CALM.clock) + i / 10, left: (scene.left ?? CALM.left) - i / 10 }, 0.1);
    if (moment) all.push(moment);
  }
  return all;
}

for (const { track, name } of ROADS) test(`on the way to a sure win the last cheers come in time: ${name}`, () => {
  const race = new ComputerRace({ road: track.road, level: 1, form: 5, mud: 0 });
  const story = createStory();
  const told: [Moment, number][] = [];
  while (!race.heat.finished.has(race.selfId)) {
    const { cart } = race.self!;
    const along = look(race)!.share * track.length;
    const side = track.bank ? firmLine(track, along + 9) : track.treats ? feedLine(track, along, 1, () => true) : 1;
    race.tick(race.heat.started ? autopilot(race.track, cart, 'smart', { side, effort: 1 }) : NO_INPUT);
    const moment = story.next(look(race)!, 1 / TICK_RATE);
    if (moment) told.push([moment, race.heat.clock]);
  }
  const end = race.heat.finished.get(race.selfId)!;
  const before = (moment: Moment) => told.filter(([m]) => m === moment).map(([, clock]) => (end - clock) / TICK_RATE);
  assert.equal(before('go').length, 1);
  const [final, ...more] = before('final');
  assert.ok(final > 3 && final < 8, `final ${final}`);
  assert.equal(more.length, 0);
  // Somebody close behind is another story.
  for (const near of before('near')) assert.ok(near > final + 1.5 && near < 18, `near ${near}`);
  assert.equal(before('late').length, 0);
});

test('nobody is told that they will win while somebody is right behind them', () => {
  const story = createStory();
  tell(story, {}, 2);
  assert.deepEqual(tell(story, { clock: 78, share: 0.87, left: 12, behind: 0.5 }, 3), ['duel']);
  assert.deepEqual(tell(story, { clock: 81, share: 0.9, left: 9, behind: 1.6 }, 1), ['near']);
});

test('two carts side by side are not passing each other all the way', () => {
  const story = createStory();
  tell(story, { at: 1, ahead: 0.3 }, 2);
  const all = Array.from({ length: 12 }, (_, i) => tell(story, { clock: 42 + i / 2, at: i % 2, ahead: 0.1, behind: 0.1 }, 0.5)).flat();
  assert.deepEqual(all, []);
  assert.deepEqual(tell(story, { clock: 50, at: 0 }), ['pass']);
  assert.deepEqual(tell(story, { clock: 52, at: 1, ahead: 1 }), ['lost']);
});

test('whoever has made up most of what they lost is told so, but not again for the same', () => {
  const story = createStory();
  tell(story, { at: 3, ahead: 1, lag: 6 }, 2);
  assert.deepEqual(tell(story, { clock: 43, at: 3, ahead: 1, lag: 2 }), [], 'still last');
  assert.deepEqual(tell(story, { clock: 45, at: 2, ahead: 1, lag: 2 }).slice(0, 1), ['comeback']);
  assert.ok(!tell(story, { clock: 47, at: 2, ahead: 1, lag: 2 }, 4).includes('comeback'));
});

test('without a hope of winning the last metres are for something kind', () => {
  const story = createStory();
  tell(story, { at: 3, ahead: 9, lag: 20 }, 2);
  assert.deepEqual(tell(story, { clock: 80, share: 0.86, left: 13, at: 3, ahead: 9, lag: 20 }, 12.5), ['late']);
});

test('the crowd gets excited towards the end, most when it is close', () => {
  assert.equal(tension(CALM), 0);
  const [far, close] = [6, 0.4].map((behind) => tension({ ...CALM, clock: 85, share: 0.95, left: 4, behind }));
  assert.ok(far > 0.4 && far < 0.7 && close > 0.95, `${far} ${close}`);
});
