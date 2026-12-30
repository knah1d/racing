import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComputerRace } from '../net/computerRace.ts';
import { autopilot } from './autopilot.ts';
import { AWAY, TICK_RATE, type CartState } from './cart.ts';
import { decodeGhost, encodeGhost, haunt, timeAt, type Ghost } from './ghost.ts';
import { progress } from './heat.ts';
import { track, wrapAngle } from './track.ts';

/** Drives a whole race and keeps every position. */
function drive(mud = 0, name = 'রহিম মিয়া') {
  const race = new ComputerRace(track, { level: 3, form: 4321, mud }, 1);
  const path: CartState[] = [];
  const done = () => race.heat.finished.get(race.selfId);
  // A little longer than the race itself, as in the game, which waits before it shows the results.
  while (race.heat.clock < (done() ?? Infinity) + 60) {
    const { cart } = race.self!;
    if (done() === undefined) assert.equal(race.recording(), null, 'not finished yet');
    if (race.heat.started) path[race.heat.clock] = { ...cart };
    race.tick(autopilot(cart, 'smart', { side: 1.5 * Math.sin(race.heat.clock / 200), effort: 1 }));
  }
  return { race, path, recording: race.recording(name)! };
}

const { path, recording, race } = drive(1234567 % 1e6);
const letters = encodeGhost(recording);
const read = decodeGhost(letters, track)!;

test('a race fits in a link, and comes out as it went in', (t) => {
  t.diagnostic(`${letters.length} letters`);
  assert.ok(letters.length < 420, `${letters.length} letters`);
  assert.match(letters, /^[A-Za-z0-9.-]+[a-z]$/);
  const { marks: _, ...facts } = read;
  assert.deepEqual(facts, { level: 3, form: 4321, mud: 234567, kind: 1, name: 'রহিম মিয়া', time: race.heat.finished.get('you') });
});

test('the ghost drives where the cart drove, and faces the same way', (t) => {
  let [sum, worst, astray, count] = [0, 0, 0, 0];
  for (let clock = 0; clock < read.time; clock += 7) {
    const [was, is] = [path[clock], haunt(read, track, clock)];
    const off = Math.hypot(is.x - was.x, is.z - was.z);
    sum += off;
    count++;
    worst = Math.max(worst, off);
    if (was.speed < 3) continue;
    // How a cart swings when it is hit cannot be told from where it went, so that may differ for a moment.
    if (Math.max(Math.abs(wrapAngle(is.heading - was.heading)), Math.abs(wrapAngle(is.cartHeading - was.cartHeading))) > 0.25) astray++;
  }
  t.diagnostic(`off by ${((sum / count) * 100).toFixed(0)} cm on average, ${(worst * 100).toFixed(0)} cm at worst; faces elsewhere ${((astray / count) * 100).toFixed(1)}% of the time`);
  assert.ok(sum / count < 0.12 && worst < 1);
  assert.ok(astray / count < 0.05);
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
    const again = new ComputerRace(track, recording, 1, ghost);
    while (again.heat.clock < 30 * TICK_RATE) again.tick(autopilot(again.self!.cart));
    return JSON.stringify([...again.riders.values()].map(({ cart }) => cart));
  };
  assert.equal(rerun(read), rerun(null));
  assert.equal(new ComputerRace(track, read).riders.size, 4);
  assert.ok(path.at(-1)!.called === AWAY);
});

test('links that were cut off, mistyped or made up are refused', () => {
  assert.equal(decodeGhost('', track), null);
  for (const junk of ['g', 'abc123', 'AAAAg', 'A'.repeat(5000) + 'g', '<script>g', '=====g', 'বাংলাg']) assert.equal(decodeGhost(junk, track), null, junk.slice(0, 20));
  for (let i = 0; i < letters.length; i += 5) {
    assert.equal(decodeGhost(letters.slice(0, i), track), null, `cut after ${i}`);
    const other = letters[i] === 'B' ? 'C' : 'B';
    assert.equal(decodeGhost(letters.slice(0, i) + other + letters.slice(i + 1), track), null, `changed letter ${i}`);
  }
  // Made with care, but impossible.
  const forged: Partial<Ghost>[] = [{ time: 60 }, { level: 99 }, { kind: 9 }, { mud: 4e9 }, { time: read.time + 900 }, { marks: read.marks.slice(0, 50) }, { name: 'x'.repeat(200) }];
  for (const lie of forged) assert.equal(decodeGhost(encodeGhost({ ...recording, ...lie }), track), null, JSON.stringify(lie).slice(0, 40));
});
