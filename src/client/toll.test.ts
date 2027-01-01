import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComputerRace } from '../net/computerRace.ts';
import { autopilot, place } from '../sim/autopilot.ts';
import { NO_INPUT, type CartInput, type CartState } from '../sim/cart.ts';
import { feedLine } from '../sim/fair.ts';
import { firmLine } from '../sim/river.ts';
import { createToll } from './toll.ts';

/** Drives a race as the computer would, but for one bad habit. Returns the time in seconds and what is said to have cost the most. */
function drive(road: number, habit: (cart: CartState, clock: number) => Partial<CartInput>, mud = 0, side?: number) {
  const race = new ComputerRace({ road, level: 1, form: 5, mud });
  const toll = createToll();
  while (!race.heat.finished.has(race.selfId)) {
    const { cart } = race.self!;
    const along = place(race.track, cart).along;
    const wish = side ?? (race.track.bank ? firmLine(race.track, along + 9) : race.track.treats ? feedLine(race.track, along, 1, () => true) : 1);
    const input = race.heat.started ? { ...autopilot(race.track, cart, 'smart', { side: wish, effort: 1 }), ...habit(cart, race.heat.clock) } : NO_INPUT;
    race.tick(input);
    toll.note(race, input);
  }
  return { time: race.heat.finished.get(race.selfId)! / 60, worst: toll.worst(race) };
}
/** Lets them gallop until they are nearly out of breath, and then get it back. */
function well() {
  let gallops = false;
  return ({ stamina }: CartState) => {
    gallops = gallops ? stamina > 0.08 : stamina > 0.5;
    return { urge: gallops };
  };
}

test('whoever drives well has nothing to blame but the others', () => {
  for (const road of [0, 1, 2]) {
    const { worst } = drive(road, well());
    assert.ok(!worst || (worst.about.s <= 2 && worst.text.includes('ধাক্কা')), JSON.stringify(worst));
  }
});

test('the seconds are those that the same race takes longer, or a few less', () => {
  const best = [0, 1].map((road) => drive(road, well()).time);
  for (const [word, road, { time, worst }] of [
    ['দম', 0, drive(0, () => ({ urge: true }))],
    ['দম', 1, drive(1, () => ({ urge: true }))],
    ['হাট চেপে', 0, drive(0, (_, clock) => ({ urge: clock % 70 < 8 }))],
    ['বালিতে', 1, drive(1, well(), 0, 0)],
  ] as const) {
    const lost = time - best[road];
    assert.ok(worst?.text.includes(word), `${word}: ${worst?.text}`);
    assert.ok(worst!.about.s > lost * 0.6 && worst!.about.s < lost * 1.15 + 1, `${word}: says ${worst!.about.s}, lost ${lost.toFixed(1)}`);
  }
});

test('grass that was left behind is counted', () => {
  const { worst } = drive(2, well(), 0, 0);
  assert.ok(worst?.text.includes('ঘাস') && worst.about.n >= 5, JSON.stringify(worst));
});
