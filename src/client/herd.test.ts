import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComputerRace } from '../net/computerRace.ts';
import { cleanLook, teamOf, withItem, withTeam } from '../net/attire.ts';
import { createCart, KINDS, NO_INPUT, TEAMS, TUNING, tuningOf } from '../sim/cart.ts';
import { progress } from '../sim/heat.ts';
import { ROADS } from '../sim/track.ts';
import { createHerd, YOKES } from './herd.ts';

const start = (saved: string | null = null) => {
  const all = { day: 100, text: saved };
  return { all, herd: createHerd(saved, (text) => (all.text = text), () => all.day, () => 0.5) };
};

test('one ox can be won on level 5 and the other on level 10, with an ordinary race in between', () => {
  const { herd, all } = start();
  assert.equal(herd.stake(0, 4), null);
  assert.equal(herd.stake(1, 9), null, 'only on his own road');
  const first = herd.stake(0, 5)!;
  assert.deepEqual([first.ox, first.defended, first.ahead, first.strength, first.team], [0, false, 0, 10, 2]);
  assert.equal(herd.settle(first, true, 5), false);
  assert.deepEqual([herd.won(), herd.team()], [1, 1], 'it is in the yoke at once');
  assert.equal(herd.stake(0, 12), null, 'first a race with it');
  herd.pass(1);
  assert.equal(herd.stake(0, 12), null);
  herd.pass(0);
  assert.equal(herd.stake(0, 9), null);
  const second = herd.stake(0, 10)!;
  assert.deepEqual([second.ox, second.ahead, second.team], [1, 4, 1]);
  herd.settle(second, true, 10);
  assert.equal(herd.next(0), null);
  const again = createHerd(all.text, () => {}, () => 100);
  assert.deepEqual([again.won(), again.team()], [2, 2]);
  again.swap();
  assert.deepEqual([again.won(), again.team()], [2, 0]);
});

test('a lost race for an ox is the same race again, and after three of them he is slower', () => {
  const { herd } = start();
  const first = herd.stake(0, 7)!;
  assert.deepEqual([0, 1].map(() => herd.settle(herd.stake(0, 7)!, false, 7)), [false, false]);
  assert.deepEqual(herd.stake(0, 7), first);
  assert.equal(herd.settle(first, false, 7), true);
  assert.equal(herd.stake(0, 7)!.strength, 8);
  for (let i = 0; i < 60; i++) herd.settle(herd.stake(0, 7)!, false, 7);
  assert.equal(herd.stake(0, 7)!.strength, 1);
});

test('he wants one back on a new day and on round levels, and it can be won again at once', () => {
  const { herd, all } = start(JSON.stringify({ mine: 2, beaten: 2, day: 100, mark: 10 }));
  assert.equal(herd.stake(0, 14), null);
  assert.ok(herd.stake(0, 15)!.defended);
  all.day = 101;
  const back = herd.stake(0, 3)!;
  assert.deepEqual([back.ox, back.defended, back.ahead, back.team], [1, true, 8, 0]);
  herd.settle(back, true, 3);
  assert.equal(herd.won(), 2, 'nothing changes hands');
  assert.equal(herd.stake(0, 14), null, 'not before tomorrow');
  const level = herd.stake(0, 16)!;
  assert.equal(level.ahead, 12);
  herd.settle(level, false, 16);
  assert.deepEqual([herd.won(), herd.team()], [1, 1]);
  const owed = herd.stake(0, 2)!;
  assert.deepEqual([owed.ox, owed.defended, owed.ahead, owed.team], [1, false, 8, 1], 'on any level');
  herd.settle(owed, true, 16);
  herd.pass(0);
  assert.equal(herd.stake(0, 19), null);
  assert.ok(herd.stake(0, 20)!.defended);
});

test('a race without end never takes more than is there, whatever was saved', () => {
  for (const saved of ['{', 'null', '{"mine":9,"day":"x","form":-4}', '{"mine":-1}']) {
    const { herd, all } = start(saved);
    for (let i = 0; i < 40; i++) {
      all.day++;
      const stake = herd.stake(0, 12);
      if (stake) herd.settle(stake, i % 3 === 0, 12);
      else herd.pass(0);
      assert.ok(herd.won() >= 0 && herd.won() <= 2 && YOKES[herd.team()]);
    }
  }
});

test('only his oxen change what a cart can do, and no mud stops it for good', () => {
  const { track } = ROADS[0];
  KINDS.forEach(({ tuning }, kind) => {
    const [own, one, both] = TEAMS.map((_, team) => tuningOf(createCart(track, 0, kind, 0, team)));
    assert.deepEqual(own, tuning);
    assert.ok(own.gallopSpeed < one.gallopSpeed && one.gallopSpeed < both.gallopSpeed);
    assert.ok(own.mudDrag < one.mudDrag && one.mudDrag <= both.mudDrag && both.mudDrag < 0.75);
  });
  assert.equal(TUNING.gallopSpeed, 12);
  assert.equal(YOKES.length, TEAMS.length);
});

test('a race for an ox is against him alone, who waits beside the player or as far ahead as he may', () => {
  const { track } = ROADS[0];
  for (const ahead of [0, 4, 20]) {
    const race = new ComputerRace({ road: 0, level: 5, form: 9, mud: 0 }, 1, null, 1, { rival: 'kalu', ahead, strength: 10, team: 2 });
    assert.deepEqual([...race.riders.keys()], ['kalu', 'you']);
    const [his, own] = ['kalu', 'you'].map((id) => race.riders.get(id)!.cart);
    assert.ok(Math.abs(progress(track, his) - progress(track, own) - ahead) < 0.2);
    assert.deepEqual([his.team, own.team, own.kind], [2, 1, 1]);
    while (!race.heat.finished.has('kalu')) race.tick(NO_INPUT);
    assert.ok(race.heat.finished.get('kalu')! < 60 * 90, 'he means it');
  }
});

test('which oxen somebody shows travels with what they wear', () => {
  const look = withItem(0, 'horns', 3);
  for (const team of TEAMS.keys()) assert.deepEqual([teamOf(cleanLook(withTeam(look, team))), cleanLook(withTeam(look, team)) & 0x7fff], [team, look]);
  assert.equal(cleanLook(withTeam(look, 7)), 0);
  assert.equal(cleanLook(2 ** 40), 0);
});
