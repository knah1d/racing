import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, type Room } from '@colyseus/sdk';
import { MAX_RIDERS, ROOM_NAME } from '../net/protocol.ts';
import { createServer } from './server.ts';

const PORT = 25671;
const server = createServer();
const client = new Client(`http://127.0.0.1:${PORT}`);
const rooms: Room[] = [];

async function join(code: unknown): Promise<Room> {
  const room = await client.joinOrCreate<any>(ROOM_NAME, { code });
  room.reconnection.enabled = false;
  rooms.push(room);
  return room;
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
  const start = b.state.riders.get(a.sessionId).speed;
  for (let i = 0; i < 30; i++) {
    a.send('input', [[1, 0, 0, 0, 0]]);
    await sleep(16);
  }
  await until('b sees a moving', () => b.state.riders.get(a.sessionId).speed > start + 1);
  assert.equal(b.state.riders.get(b.sessionId).speed, 0);
  await a.leave();
  await until('b is alone', () => b.state.riders.size === 1);
});

test('the server runs in real time', async () => {
  const room = await join('ffffff');
  await until('the state arrives', () => room.state.riders?.size === 1);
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

test('a room holds eight riders, each on their own grid slot', async () => {
  const all = await Promise.all([await join('dddddd'), ...Array.from({ length: MAX_RIDERS - 1 }, () => join('dddddd'))]);
  assert.equal(new Set(all.map((r) => r.roomId)).size, 1);
  await until('everyone is visible', () => all.every((r) => r.state.riders?.size === MAX_RIDERS));
  const slots = [...all[0].state.riders.values()].map((r: any) => r.slot);
  assert.equal(new Set(slots).size, MAX_RIDERS);
});
