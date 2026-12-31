import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAsking, DAYS, wayOf } from './asking.ts';

/** A phone that remembers, and is visited again and again. */
const phone = (text: string | null = null) => {
  const kept = { text };
  return () => createAsking(kept.text, (now) => (kept.text = now));
};
const DAY = 20_000;

test('the first visit is not another day, the next morning is', () => {
  const visit = phone();
  assert.equal(visit().open(DAY), false);
  assert.equal(visit().open(DAY), false, 'the same day again');
  assert.equal(visit().open(DAY + 1), true);
  assert.equal(visit().open(DAY + 1), false);
});

test('asks once a day, on three days, and then never again', () => {
  const visit = phone();
  assert.equal(visit().ask(DAY, true), 'keepWon');
  assert.equal(visit().ask(DAY, true), null, 'another win on the same day');
  assert.equal(visit().ask(DAY + 4, false), 'keepBack');
  assert.equal(visit().ask(DAY + 5, true), 'keepLast');
  for (let day = DAY + 6; day < DAY + 60; day++) assert.equal(visit().ask(day, true), null);
  assert.equal(DAYS, 3);
});

test('whoever has installed it is left in peace, until it is taken off the phone', () => {
  const visit = phone();
  visit().settle(true);
  assert.ok(visit().isInstalled());
  assert.equal(visit().ask(DAY, true), null);
  visit().settle(false);
  assert.equal(visit().ask(DAY, true), 'keepWon');
});

test('the icon is new only once', () => {
  const visit = phone();
  assert.deepEqual([visit().moveIn(), visit().moveIn()], [true, false]);
});

test('a broken memory is a new one', () => {
  for (const text of ['', 'null', '{"asked":-2,"seen":"x","installed":1}', '{']) {
    const visit = phone(text);
    assert.equal(visit().open(DAY), false);
    assert.equal(visit().ask(DAY, false), 'keepBack');
  }
});

test('knows how each browser installs', () => {
  const android = (rest: string) => `Mozilla/5.0 (Linux; Android 10; K${rest}`;
  assert.equal(wayOf(android(') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36'), 5), 'menu');
  assert.equal(wayOf('Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', 5), 'menu');
  assert.equal(wayOf(android('; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/154.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0.0;]'), 5), 'chrome');
  const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  assert.equal(wayOf(`${iPhone} Version/26.0 Mobile/15E148 Safari/604.1`, 5), 'share');
  assert.equal(wayOf(`${iPhone} Mobile/15E148 [FBAN/FBIOS;FBAV/540.0.0.0;]`, 5), null);
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
  assert.equal(wayOf(mac, 5), 'share', 'an iPad');
  assert.equal(wayOf(mac, 0), null);
  assert.equal(wayOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36', 0), null);
});
