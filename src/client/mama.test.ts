import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createMama, STAKE, type Outcome, type Own } from './mama.ts';
import type { Lines } from './repertoire.ts';

type Seen = 'bump' | 'tired' | 'rare' | 'pass';
const LINES = JSON.parse(readFileSync(new URL('./mama.json', import.meta.url), 'utf8')) as Lines<Seen | Own>;
const LOST: Outcome = { won: false, last: false, gap: 400, best: 0, paid: false, ox: null };
const WON: Outcome = { ...LOST, won: true, gap: null };

/** Always the same luck, so a test cannot fail now and then. */
function dice(seed = 7) {
  return () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
}
const meet = (saved: string | null = null, seed = 7) => {
  const kept = { text: saved };
  return { kept, mama: createMama<Seen>(LINES, saved, (text) => (kept.text = text), dice(seed)) };
};

test('he greets a newcomer, and later somebody who was away or lost yesterday', () => {
  const { mama, kept } = meet();
  assert.equal(mama.greet(100)?.moment, 'hello');
  assert.equal(meet(kept.text).mama.greet(100), null, 'once a day is enough');
  assert.equal(meet(kept.text).mama.greet(105)?.text, LINES.back[0][0]);
  mama.settle(LOST);
  assert.equal(meet(kept.text).mama.greet(101)?.text, LINES.back[1][0]);
  mama.settle(WON);
  assert.equal(meet(kept.text).mama.greet(101), null);
});

test('he remembers who is still to be paid back, and says so the next day', () => {
  const { mama, kept } = meet();
  mama.greet(100, 1);
  mama.settle(LOST);
  assert.equal(meet(kept.text).mama.greet(100, 1), null, 'not on the same day');
  for (const rival of [0, 1, 2]) assert.equal(meet(kept.text).mama.greet(101, rival)?.text, LINES.owed[rival][0]);
});

test('paying somebody back is what he talks about, whoever wins; and it is no lost race like the others', () => {
  const { mama } = meet();
  for (let i = 0; i < 2; i++) mama.settle(LOST);
  assert.equal(mama.settle({ ...LOST, paid: true }).sayings[0].moment, 'avenged');
  assert.notEqual(mama.settle(LOST).sayings[0].moment, 'kind');
  assert.equal(mama.settle({ ...WON, paid: true }).sayings[0].moment, 'avenged');
});

test('whoever beats a bet is paid, and nobody else', () => {
  let paid = 0;
  for (let seed = 1; seed < 200; seed++) {
    const { mama } = meet(null, seed * 991);
    const { moment } = mama.wager()!;
    const outcome = seed % 2 ? WON : { ...LOST, last: true };
    const slipped = seed % 3 === 0 && mama.slip();
    const { pay, sayings } = mama.settle(outcome);
    const beaten = !slipped && (moment.startsWith('dare') || outcome.won);
    assert.equal(pay, beaten ? STAKE : 0, `${moment} ${JSON.stringify(outcome)}`);
    assert.equal(sayings.some((saying) => saying.moment === 'paid'), beaten);
    assert.ok(sayings.length, 'he is never lost for words at the end');
    paid += pay;
  }
  assert.ok(paid);
});

test('after three lost races he is kind, and no longer bets against the player', () => {
  const { mama } = meet();
  const endings = Array.from({ length: 8 }, () => {
    const bet = mama.wager()!.moment;
    return { bet, ending: mama.settle({ ...LOST, last: true }).sayings[0].moment };
  });
  for (const { ending } of endings.slice(2)) assert.equal(ending, 'kind');
  for (const { bet } of endings.slice(3)) assert.match(bet, /^(dareTired|kind)$/);
  assert.equal(mama.settle(LOST).sayings[0].moment, 'better');
  assert.equal(mama.settle(WON).sayings[0].moment, 'win');
});

test('he eats the mike only if he offered to', () => {
  const ate = Array.from({ length: 300 }, (_, i) => {
    const { mama } = meet(null, i * 7919 + 3);
    const offered = mama.wager()!.text === LINES.betNoWin.at(-1)![0];
    assert.equal(mama.settle(WON).sayings[0].moment === 'ateMike', offered);
    return offered;
  });
  assert.ok(ate.includes(true));
});

test('new lines come first, and none comes back soon', () => {
  const { mama, kept } = meet();
  assert.deepEqual(LINES.bump.map(() => mama.say('bump')?.text).sort(), LINES.bump.map(([text]) => text).sort());
  assert.equal(mama.say('bump'), null);
  assert.equal(meet(kept.text).mama.say('bump'), null, 'also after coming back');
  for (const moment of ['rare', 'pass', 'tired', 'win', 'lose', 'betLast', 'lastHome', 'paid', 'streak', 'hair', 'back', 'kind'] as const) for (let i = 0; i < 5; i++) mama.say(moment);
  assert.ok(mama.say('bump'));
});

test('whatever is stored, he can still talk', () => {
  for (const saved of ['', 'null', '{', '[]', '{"heard":5,"recent":[1,null],"wins":-2,"ended":"x"}']) assert.ok(meet(saved).mama.wager());
});

test('after a race for an ox he talks about that ox, and greets with the one that is wanted back', () => {
  const { mama } = meet();
  mama.greet(1);
  const ended = (ox: number, won: boolean) => {
    const [saying] = mama.settle({ ...(won ? WON : LOST), ox }).sayings;
    return [saying?.moment, saying?.i];
  };
  assert.equal(ended(0, true)[0], 'oxWon');
  assert.deepEqual(ended(0, false), ['oxLost', 0]);
  assert.deepEqual(ended(1, false), ['oxLost', 1]);
  const again = mama.greet(2, 0, 1);
  assert.deepEqual([again?.moment, again?.i], ['wants', 1]);
});
