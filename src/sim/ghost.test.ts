import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComputerRace } from '../net/computerRace.ts';
import { autopilot } from './autopilot.ts';
import { AWAY, NO_INPUT, TICK_RATE, type CartState } from './cart.ts';
import { feedLine } from './fair.ts';
import { decodeGhost, encodeGhost, haunt, timeAt, type Ghost } from './ghost.ts';
import { progress } from './heat.ts';
import { headStart } from './rivals.ts';
import { firmLine } from './river.ts';
import { locate, ROADS, track, wrapAngle } from './track.ts';

/** Drives a whole race and keeps every position. */
function drive(road: number, mud = 0, name = 'রহিম মিয়া') {
  const { track } = ROADS[road];
  const race = new ComputerRace({ road, level: 3, form: 4321, mud }, 1);
  const path: CartState[] = [];
  const done = () => race.heat.finished.get(race.selfId);
  // A little longer than the race itself, as in the game, which waits before it shows the results.
  while (race.heat.clock < (done() ?? Infinity) + 60) {
    const { cart } = race.self!;
    if (done() === undefined) assert.equal(race.recording(), null, 'not finished yet');
    if (race.heat.started) path[race.heat.clock] = { ...cart };
    const { along } = locate(track, cart.x, cart.z);
    const line = track.bank ? firmLine(track, (along + 9) % track.length) : track.treats ? feedLine(track, along, 0, () => true) : 1.5 * Math.sin(race.heat.clock / 200);
    race.tick(autopilot(track, cart, 'smart', { side: line, effort: 1 }));
  }
  return { race, path, recording: race.recording(name)! };
}

const village = drive(0, 1234567 % 1e6);
const { path, recording, race } = village;
const letters = encodeGhost(recording);
const read = decodeGhost(letters)!;
const river = drive(1);
const fair = drive(2);

test('a race fits in a link, and comes out as it went in', (t) => {
  t.diagnostic(`${letters.length} letters`);
  assert.ok(letters.length < 420, `${letters.length} letters`);
  assert.match(letters, /^[A-Za-z0-9.-]+[a-z]$/);
  const { marks: _, ...facts } = read;
  assert.deepEqual(facts, { road: 0, level: 3, form: 4321, mud: 234567, kind: 1, team: 0, name: 'রহিম মিয়া', time: race.heat.finished.get('you') });
  for (const [road, { race, recording }] of [[1, river], [2, fair]] as const) {
    const there = decodeGhost(encodeGhost(recording))!;
    assert.deepEqual([there.road, there.time], [road, race.heat.finished.get('you')]);
  }
});

test('a link sent when there was only the village road still brings the same race', () => {
  const ghost = decodeGhost('AQIFAwkAAAAAE5gAcRLgpqjgpr7gprngpr.gpqbgpr4dYzBkUXBuf4uJpI65kMKQwo7Ci72HsoOnfJ54mnWTcY5vjm6Ob45xj3WOeo1-jYOMiI-Loo22jr-Oupqzl6mNoIOZe5F1knGRb4xqj2iRZZFlk2aTbZxxmXisg7-NwJvBl8OWs5Wii5WBjHiId4l5i3WLcY1vjm6QbpRulnSmert.wYXAiLeKqoyijpiOkI2MioyGjICOe490knGQcI9vjW-Tcad2u3rBfMCAtoSsh6CJlYyPj4yPjI2Mio2FjICOe491kHGRb5tusm7Db8RywXW2eqp.n4SViY6NjY-NkIqQ-9Yg')!;
  const { marks: _, ...facts } = ghost;
  assert.deepEqual(facts, { road: 0, level: 5, form: 777, mud: 0, kind: 2, team: 0, name: 'নাহিদা', time: 5016 });
  const { x, z } = haunt(ghost, track, 2000);
  assert.ok(Math.hypot(x - 90.797, z - 80.625) < 0.01, `${x}, ${z}`);
});

for (const { path, recording } of [village, river, fair]) test(`the ghost drives where the cart drove, and faces the same way: ${ROADS[recording.road].name}`, (t) => {
  const read = decodeGhost(encodeGhost(recording))!;
  const { track } = ROADS[read.road];
  let [sum, worst, astray, count, hit] = [0, 0, 0, 0, -Infinity];
  for (let clock = 0; clock < read.time; clock++) {
    if (path[clock].jolt > 0.05) hit = clock;
    if (clock % 7) continue;
    const [was, is] = [path[clock], haunt(read, track, clock)];
    const off = Math.hypot(is.x - was.x, is.z - was.z);
    sum += off;
    count++;
    // A knock throws it aside between two marks.
    if (clock - hit >= TICK_RATE) worst = Math.max(worst, off);
    // How a cart swings when it is hit cannot be told from where it went.
    if (was.speed < 3 || clock - hit < TICK_RATE) continue;
    if (Math.max(Math.abs(wrapAngle(is.heading - was.heading)), Math.abs(wrapAngle(is.cartHeading - was.cartHeading))) > 0.25) astray++;
  }
  t.diagnostic(`off by ${((sum / count) * 100).toFixed(0)} cm on average, ${(worst * 100).toFixed(0)} cm at worst; faces elsewhere ${((astray / count) * 100).toFixed(1)}% of the time`);
  assert.ok(sum / count < 0.12 && worst < 1);
  assert.ok(astray / count < 0.01);
  for (const clock of [-240, -1, 0, read.time, read.time + 9999]) {
    const cart = haunt(read, track, clock);
    assert.ok([cart.x, cart.z, cart.heading, cart.cartHeading, cart.speed].every(Number.isFinite), `at ${clock}`);
  }
  assert.ok(haunt(read, track, -100).speed === 0, 'it waits for the start signal');
});

test('the gap to a ghost is the time it was in the same place', () => {
  for (const clock of [300, 2000, 4000]) assert.ok(Math.abs(timeAt(read, progress(track, path[clock])) - clock) < 6, `${clock}`);
  assert.equal(timeAt(read, 1e6), read.time);
  assert.ok(timeAt(read, -50) >= 0);
});

test('a ghost drives along without touching anybody, and brings the same rivals', () => {
  const rerun = (ghost: Ghost | null) => {
    const again = new ComputerRace(recording, 1, ghost);
    while (again.heat.clock < 30 * TICK_RATE) again.tick(autopilot(track, again.self!.cart));
    return JSON.stringify([...again.riders.values()].map(({ cart }) => cart));
  };
  assert.equal(rerun(read), rerun(null));
  assert.equal(new ComputerRace(read).riders.size, 4);
  assert.ok(path.at(-1)!.called === AWAY);
});

test('links that were cut off, mistyped or made up are refused', () => {
  assert.equal(decodeGhost(''), null);
  for (const junk of ['g', 'abc123', 'AAAAg', 'A'.repeat(5000) + 'g', '<script>g', '=====g', 'বাংলাg']) assert.equal(decodeGhost(junk), null, junk.slice(0, 20));
  for (let i = 0; i < letters.length; i += 5) {
    assert.equal(decodeGhost(letters.slice(0, i)), null, `cut after ${i}`);
    const other = letters[i] === 'B' ? 'C' : 'B';
    assert.equal(decodeGhost(letters.slice(0, i) + other + letters.slice(i + 1)), null, `changed letter ${i}`);
  }
  // Made with care, but impossible.
  const forged: Partial<Ghost>[] = [{ time: 60 }, { level: 0 }, { kind: 9 }, { mud: 4e9 }, { time: read.time + 900 }, { marks: read.marks.slice(0, 50) }, { name: 'x'.repeat(200) }];
  for (const lie of forged) assert.equal(decodeGhost(encodeGhost({ ...recording, ...lie })), null, JSON.stringify(lie).slice(0, 40));
});

test('a level that does not fit into a link becomes one with the same race', () => {
  const race = new ComputerRace({ road: 0, level: 13, form: 77, mud: 0 });
  while (!race.heat.finished.has('you')) race.tick(race.heat.started ? autopilot(race.track, race.self!.cart, 'smart', { side: 1, effort: 1 }) : NO_INPUT);
  for (let i = 0; i < 60; i++) race.tick(NO_INPUT);
  const lap = race.recording('লাবু')!;
  for (const [level, sent] of [[11, 11], [255, 255], [256, 253], [257, 254], [258, 255], [1000, 253]]) {
    const read = decodeGhost(encodeGhost({ ...lap, level }))!;
    assert.equal(read.level, sent);
    assert.equal(headStart(0, read.level), headStart(0, level));
  }
});
