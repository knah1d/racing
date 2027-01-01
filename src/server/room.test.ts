import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, ErrorCode, type Room } from '@colyseus/sdk';
import { CODE_TAKEN, ROOM_FULL, ROOM_NAME } from '../net/protocol.ts';
import { createServer } from './server.ts';

const PORT = 25671;
const server = createServer();
const client = new Client(`http://127.0.0.1:${PORT}`);
const rooms: Room[] = [];

async function join(code: unknown, options = {}): Promise<Room> {
  const room = await client.joinOrCreate<any>(ROOM_NAME, { code, name: 'লাবু', ...options });
  room.reconnection.enabled = false;
  rooms.push(room);
  return room;
}

/** Drives everybody to the start signal. */
async function begin(...riders: Room[]): Promise<void> {
  await until('everybody is there', () => riders.every((r) => r.state.riders?.size === riders.length));
  for (const r of riders) {
    r.send('here', { road: r.state.nextRoad, away: false });
    r.send('ready', { round: r.state.round, ready: true });
  }
  await until('the race starts', () => riders.every((r) => r.state.running));
  await sleep(2900);
  await until('the signal', () => riders[0].state.clock >= 0);
}

async function until(what: string, check: () => boolean): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await sleep(20);
  }
  assert.fail(`timed out waiting until ${what}`);
}

before(() => server.listen(PORT, '127.0.0.1'));
after(async () => {
  await Promise.allSettled(rooms.map((r) => r.leave()));
  await server.gracefullyShutdown(false);
});

test('two players with the same code race together, and see each other leave', async () => {
  const [a, b] = [await join('aaaaaa'), await join('aaaaaa')];
  assert.equal(a.roomId, b.roomId);
  await until('both see two riders', () => a.state.riders?.size === 2 && b.state.riders?.size === 2);
  assert.equal(b.state.running, false);
  await begin(a, b);
  for (let i = 0; i < 30; i++) {
    a.send('input', [[1, 0, 0, 0, 0]]);
    await sleep(16);
  }
  await until('b sees a moving', () => b.state.riders.get(a.sessionId).speed > 1);
  assert.equal(b.state.riders.get(b.sessionId).speed, 0);
  await a.leave();
  await until('the computer drives for a', () => b.state.riders.get(a.sessionId).session === '');
  await until('and the cart moves on', () => b.state.riders.get(a.sessionId).speed > 3);
});

test('the server runs in real time', async () => {
  const room = await join('ffffff');
  await begin(room, await join('ffffff'));
  const me = () => room.state.riders.get(room.sessionId);
  room.send('input', [[0, 0, 0, 0, 0]]);
  await until('the first input is counted', () => me().ack > 0);
  for (let i = 0; i < 60; i++) {
    room.send('input', [[1, 0, 0, 0, 0]]);
    await sleep(1000 / 60);
  }
  // One second of pulling is a bit over 3 m/s.
  assert.ok(me().speed > 2 && me().speed < 4.5, `speed was ${me().speed}`);
});

test('different codes are different rooms', async () => {
  const [a, b] = [await join('bbbbbb'), await join('cccccc')];
  assert.notEqual(a.roomId, b.roomId);
});

test('bad room codes are refused, even while other rooms are open', async () => {
  await join('eeeeee');
  for (const code of [undefined, 'x', 'AAAAAA', 5, {}]) await assert.rejects(join(code));
});

test('a code that was told finds the room, a wrong one opens none, and nobody opens a second room with it', async () => {
  const host = await join('4827', { key: 'host', fresh: true });
  const typed = (code: string) => client.join(ROOM_NAME, { code, key: 'friend', name: 'লাবু' });
  await assert.rejects(typed('4828'), { code: ErrorCode.MATCHMAKE_INVALID_CRITERIA });
  await assert.rejects(join('4827', { key: 'stranger', fresh: true }), { code: CODE_TAKEN });
  const friend = await typed('4827');
  rooms.push(friend);
  assert.equal(friend.roomId, host.roomId);
  await begin(host, friend);
});

test('a full room turns the next one away instead of opening another with the same code', async () => {
  const all = [await join('dddddd', { seats: 3, name: 'Kalu' }), await join('dddddd', { seats: 2 }), await join('dddddd')];
  await assert.rejects(join('dddddd'), { code: ROOM_FULL });
  await until('all three are visible', () => all.every((r) => r.state.riders?.size === 3));
  assert.equal(all[2].state.seats, 3);
  assert.equal(all[2].state.riders.get(all[0].sessionId).name, 'Kalu');
  assert.deepEqual([...all[0].state.riders.values()].map((r: any) => r.slot), [0, 1, 2]);
});

test('the room waits for a host whose connection drops while sending the link', async () => {
  const host = await join('gggggg', { seats: 3, laps: 1 });
  const { roomId } = host;
  await host.leave();
  const friend = await join('gggggg', { seats: 2, laps: 3 });
  assert.equal(friend.roomId, roomId);
  await until('the state arrives', () => friend.state.seats === 3 && friend.state.nextLaps === 1);
});

test('a room for a number of people or laps that does not exist is an ordinary one', async () => {
  const room = await join('hhhhhh', { seats: 11, laps: 7 });
  await until('the state arrives', () => room.state.seats === 2 && room.state.nextLaps === 2);
});

test('a room opens on the road that was chosen, and the host can change it before the first race', async () => {
  const [a, b] = [await join('nnnnnn', { road: 1 }), await join('nnnnnn', { road: 0 })];
  await until('both are at the river', () => [a, b].every((r) => r.state.road === 1 && r.state.nextRoad === 1));
  assert.equal(b.state.picker, a.sessionId);
  b.send('road', 0);
  for (const wrong of [7, -1, '0', null]) a.send('road', wrong);
  await sleep(150);
  assert.equal(b.state.nextRoad, 1);
  a.send('road', 0);
  await until('both are in the village', () => [a, b].every((r) => r.state.road === 0));
  const odd = await join('oooooo', { road: 'constructor' });
  await until('the state arrives', () => odd.state.seats === 2);
  assert.equal(odd.state.road, 0);
});

test('the chosen cart and the weather reach everybody in the room', async () => {
  const [a, b] = [await join('mmmmmm', { kind: 2 }), await join('mmmmmm', { kind: 99 })];
  await until('b sees the cart of a', () => b.state.riders?.get(a.sessionId)?.kind === 2);
  await until('b keeps the village cart', () => b.state.riders.get(b.sessionId)?.kind === 0);
  b.send('kind', 3);
  await until('a sees b change carts', () => a.state.riders.get(b.sessionId)?.kind === 3);
  assert.equal(a.state.rain, a.state.mud > 0);
});
