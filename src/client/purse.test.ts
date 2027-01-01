import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanLook, itemOf, PARTS, withItem } from '../net/attire.ts';
import { createPurse, EVERY, PRICE, wages } from './purse.ts';

const open = (saved: string | null = null) => {
  const kept = { text: saved };
  return { kept, purse: createPurse(saved, (text) => (kept.text = text)) };
};

test('the first thing is at most two races away, even for whoever comes last', () => {
  const { purse } = open();
  assert.equal(purse.offer().length, 0);
  purse.earn(wages(3, false));
  purse.earn(wages(3, false));
  assert.equal(purse.offer().length, 3);
});

test('a better place pays more, and no race pays nothing', () => {
  const pay = [0, 1, 2, 3, null].map((place) => wages(place, false));
  assert.deepEqual(pay, [...pay].sort((a, b) => b - a));
  assert.ok(pay.at(-1)! > 0);
  assert.ok(wages(1, true) > wages(1, false));
});

test('the offer stays the same until something is taken, also after coming back', () => {
  const { purse, kept } = open();
  purse.earn(PRICE);
  const offer = [...purse.offer()];
  assert.equal(new Set(offer.map(({ part }) => part)).size, 3, 'three of a different kind');
  purse.earn(3);
  assert.deepEqual(purse.offer(), offer);
  const back = open(kept.text).purse;
  assert.deepEqual(back.offer(), offer);
  assert.equal(back.annas(), purse.annas());
});

test('taking one costs sixteen annas and puts it on; only what is owned can be worn', () => {
  const { purse } = open();
  purse.earn(PRICE);
  const [first, second] = purse.offer();
  const before = purse.annas();
  purse.take(first);
  assert.equal(purse.annas(), before - PRICE);
  assert.equal(itemOf(purse.look(), first.part), first.item);
  purse.putOn(second);
  assert.equal(itemOf(purse.look(), second.part), 0);
  purse.take(second);
  assert.equal(purse.count(), 1, 'took something without paying');
  purse.putOn({ part: first.part, item: 0 });
  assert.equal(purse.look(), 0);
});

test('everything can be bought once, and then the shop is empty', () => {
  const { purse } = open();
  for (let i = 0; i < EVERY; i++) {
    purse.earn(PRICE);
    assert.ok(purse.offer().length > 0);
    purse.take(purse.offer()[0]);
  }
  assert.ok(purse.full());
  purse.earn(PRICE * 3);
  assert.equal(purse.offer().length, 0);
});

test('a broken purse is replaced by a new one', () => {
  for (const junk of ['', '{', 'null', '[]', '{"annas":-4,"look":"x","owned":7,"offer":{}}']) {
    const { purse } = open(junk);
    assert.ok(purse.annas() > 0);
    assert.equal(purse.look(), 0);
  }
});

test('looks from outside are made safe', () => {
  const all = PARTS.reduce((look, part) => withItem(look, part, 4), 0);
  assert.equal(cleanLook(all), all);
  for (const bad of [-1, 1.5, NaN, Infinity, 2 ** 18, withItem(0, 'horns', 5), '3', null, {}]) assert.equal(cleanLook(bad), 0);
});
