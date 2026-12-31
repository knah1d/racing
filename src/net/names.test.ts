import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRIVERS, isRude, nameAmong, sound, troubleWith } from './names.ts';

test('a name is the same however it is written', () => {
  for (const [one, other] of [['লাবু', 'লাবূ'], ['Labu', 'LABUUU'], ['কুদ্দুস', 'কুদ্দুশ'], ['মোড়ল', 'মোরল'], ['লাবু', '⭐ লা-বু ৭']]) assert.equal(sound(one), sound(other), `${one} ${other}`);
  assert.notEqual(sound('রহিম'), sound('করিম'));
});

test('nothing rude goes on a cart, and no good name is taken for it', () => {
  for (const name of ['বাল', 'বা ল', 'f u c k', 'FUCKER', 'sh1t', 'তুই বাল']) assert.ok(isRude(name), name);
  for (const name of ['লাবু', 'বালক', 'বলাকা', 'Balaram', 'মাগুর', 'গুদাম', 'ধোনি', 'Dickson', 'Sussex', 'grape', 'Shitol', 'magician', 'জালাল', 'ইকবাল', 'Iqbal', 'গোপাল']) assert.ok(!isRude(name), name);
});

test('a name is there, fit to show, and nobody else’s', () => {
  for (const name of ['', '   ', '🔥🔥', '...', 'ু']) assert.equal(troubleWith(name), 'none', name);
  assert.equal(troubleWith('🔥বাল🔥'), 'rude');
  for (const name of ['কালু', 'kalu', ' জমিদার ', 'রহিম চাচা', 'The Jomidar']) assert.equal(troubleWith(name, DRIVERS), 'taken', name);
  for (const name of ['লাবু', 'রহিম', 'কালু ২', 'Kalu Mia']) assert.equal(troubleWith(name, DRIVERS), '', name);
});

test('friends who chose the same name get a number', () => {
  const all: string[] = [];
  for (const name of ['লাবু', 'লাবূ', 'লাবু ২', 'Labu', 'labu']) all.push(nameAmong(name, all));
  assert.deepEqual(all, ['লাবু', 'লাবূ ২', 'লাবু ৩', 'Labu', 'labu 2']);
  assert.equal(nameAmong('বাল', []), '');
  assert.equal(nameAmong(42, []), '');
});
