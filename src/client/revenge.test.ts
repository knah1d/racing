import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRevenge } from './revenge.ts';

const open = (saved: string | null = null) => {
  const kept = { text: saved };
  return { kept, revenge: createRevenge(saved, (text) => (kept.text = text)) };
};
const RACE = { road: 0, level: 3, form: 4711, mud: 12 };
const ANOTHER = { ...RACE, form: 99, mud: 0 };
const LOST = ['kalu', 'rahim', 'you', 'jomidar'];

test('a lost race can be had again, until the one who won it is beaten', () => {
  const { revenge } = open();
  assert.equal(revenge.debt(0), null);
  assert.equal(revenge.settle(RACE, LOST, 'you'), null);
  assert.deepEqual(revenge.debt(0), { to: 'kalu', form: 4711, mud: 12 });
  assert.equal(revenge.settle(RACE, ['you', 'kalu', 'rahim', 'jomidar'], 'you'), 'kalu');
  assert.equal(revenge.debt(0), null);
});

test('whoever is home before him has paid him back, also when somebody else wins; then it is that one’s turn', () => {
  const { revenge } = open();
  revenge.settle(RACE, LOST, 'you');
  revenge.settle(RACE, LOST, 'you');
  assert.equal(revenge.settle(RACE, ['rahim', 'you', 'kalu', 'jomidar'], 'you'), 'kalu');
  assert.equal(revenge.debt(0)!.to, 'rahim');
  // That was no lost race like the others.
  revenge.settle(RACE, ['rahim', 'you', 'kalu', 'jomidar'], 'you');
  assert.equal(revenge.debt(0)!.to, 'rahim');
});

test('nobody has to lose the same race for ever', () => {
  const { revenge } = open();
  revenge.settle(RACE, LOST, 'you');
  revenge.settle(RACE, LOST, 'you');
  assert.ok(revenge.debt(0));
  for (let i = 0; i < 3; i++) {
    assert.equal(revenge.settle(i ? ANOTHER : RACE, LOST, 'you'), null);
    assert.equal(revenge.debt(0), null);
  }
  // From the next win on everything is as before.
  assert.equal(revenge.settle(ANOTHER, ['you', 'kalu', 'rahim', 'jomidar'], 'you'), null);
  revenge.settle(ANOTHER, LOST, 'you');
  assert.deepEqual(revenge.debt(0), { to: 'kalu', form: 99, mud: 0 });
});

test('every road has its own, and nothing is forgotten overnight', () => {
  const { revenge, kept } = open();
  revenge.settle(RACE, LOST, 'you');
  revenge.settle({ ...ANOTHER, road: 2 }, ['jomidar', 'you', 'kalu', 'rahim'], 'you');
  const back = open(kept.text).revenge;
  assert.deepEqual([0, 1, 2].map((road) => back.debt(road)?.to), ['kalu', undefined, 'jomidar']);
  back.settle(RACE, LOST, 'you');
  assert.equal(back.debt(0), null, 'the third in a row');
});

test('what cannot be read is forgotten', () => {
  for (const saved of ['', 'null', '{', '[]', '{"debts":7}', '{"debts":[{"to":"nobody","form":1,"mud":0},{"to":"kalu","form":-1,"mud":0},{"to":"kalu","form":1}],"lost":"x"}']) {
    const { revenge } = open(saved);
    assert.deepEqual([0, 1, 2].map(revenge.debt), [null, null, null], saved);
    revenge.settle(RACE, LOST, 'you');
    assert.ok(revenge.debt(0));
  }
});
