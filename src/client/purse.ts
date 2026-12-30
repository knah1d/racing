// Your annas and what you have bought with them. Kept on this phone; nothing here makes a cart faster.
import { cleanLook, itemOf, ITEMS_EACH, PARTS, withItem, type Part } from '../net/attire.ts';

export interface Item {
  part: Part;
  item: number;
}

/** Sixteen annas make a taka, and buy one thing. */
export const PRICE = 16;
/** For the first, second, third and fourth place. */
const PAY = [6, 5, 4, 3];
/** For whoever was still on the road when the race ended. */
const LEFT_BEHIND = 2;
/** For beating a ghost: your own or a friend's. */
const GHOST = 2;
/** Everybody starts with a little, so that the first thing is only a race or two away. */
const START = 10;
/** How many things there are to choose from each time. */
const OFFERED = 3;

const EVERYTHING: readonly Item[] = PARTS.flatMap((part) => Array.from({ length: ITEMS_EACH }, (_, i) => ({ part, item: i + 1 })));
const named = ({ part, item }: Item) => part + item;
const find = (names: unknown) => 
  (Array.isArray(names) ? [...new Set(names)] : []).flatMap((name) => EVERYTHING.find((thing) => named(thing) === name) ?? []);

/** What a race pays. `place` counts from 0, and is null for whoever did not finish. */
export const wages = (place: number | null, beatGhost: boolean) =>
  (place === null ? LEFT_BEHIND : (PAY[place] ?? LEFT_BEHIND)) + (beatGhost ? GHOST : 0);

/** `saved` is what `save` was last given. */
export function createPurse(saved: string | null, save: (text: string) => void, random = Math.random) {
  let kept: Record<string, unknown> = {};
  try {
    kept = JSON.parse(saved ?? '{}') ?? {};
  } catch {
    // Start with a new one.
  }
  let annas = Number.isInteger(kept.annas) && (kept.annas as number) >= 0 ? (kept.annas as number) : START;
  let owned = find(kept.owned);
  let look = cleanLook(kept.look);
  /** They stay the same until one is taken, so there is nothing to win by trying again. */
  let offer = find(kept.offer);
  const has = ({ part, item }: Item) => !item || owned.some((o) => o.part === part && o.item === item);
  const keep = () => save(JSON.stringify({ annas, owned: owned.map(named), look, offer: offer.map(named) }));

  function layOut() {
    offer = offer.filter((thing) => !has(thing));
    if (annas < PRICE || offer.length) return;
    const left = EVERYTHING.filter((thing) => !has(thing)).map((thing) => ({ thing, luck: random() })).sort((a, b) => a.luck - b.luck);
    // Three different kinds of things, as long as there are.
    const fresh = left.filter(({ thing }, i) => left.findIndex((other) => other.thing.part === thing.part) === i);
    offer = [...fresh, ...left.filter((l) => !fresh.includes(l))].slice(0, OFFERED).map(({ thing }) => thing);
  }
  layOut();

  return {
    annas: () => annas,
    look: () => look,
    has,
    count: () => owned.length,
    /** There is nothing left to buy. */
    full: () => owned.length === EVERYTHING.length,
    /** What may be chosen now; empty while there is not enough to pay for it. */
    offer: (): readonly Item[] => offer,
    earn(pay: number) {
      annas += pay;
      layOut();
      keep();
    },
    /** Takes one of the things on offer, and puts it on. */
    take({ part, item }: Item) {
      if (!offer.some((o) => o.part === part && o.item === item)) return;
      annas -= PRICE;
      owned = [...owned, { part, item }];
      look = withItem(look, part, item);
      offer = [];
      layOut();
      keep();
    },
    putOn(thing: Item) {
      if (!has(thing) || itemOf(look, thing.part) === thing.item) return;
      look = withItem(look, thing.part, thing.item);
      keep();
    },
  };
}
export const EVERY = EVERYTHING.length;
