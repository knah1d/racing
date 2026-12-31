// Two boards in one: choosing one of three things for sixteen annas, and changing between those you own.
import { itemOf, ITEMS_EACH, PARTS, withItem, type Part } from '../net/attire.ts';
import { el } from './input.ts';
import { drawItem, ITEM_NAMES, PART_NAMES } from './items.ts';
import { createPurse, EVERY, PRICE, type Item } from './purse.ts';
import { digits, t } from './text.ts';

export const purse = createPurse(localStorage.getItem('purse'), (text) => localStorage.setItem('purse', text));

/** Draws sixteen coins, as many of them filled as there are in the purse. The last `fresh` ones drop in one by one. */
export function drawCoins(row: HTMLElement, fresh = 0): void {
  const filled = Math.min(PRICE, purse.annas());
  row.replaceChildren(...Array.from({ length: PRICE }, (_, i) => {
    const coin = document.createElement('i');
    coin.classList.toggle('full', i < filled);
    const turn = i - (filled - Math.min(fresh, filled));
    if (i < filled && turn >= 0) coin.style.animation = `drop 0.3s ${turn * 0.09}s ease-out backwards`;
    return coin;
  }));
}

export function createCloset(on: {
  /** The cart should be drawn in this. */
  worn: (look: number) => void;
  bought: () => void;
}) {
  const board = el<HTMLDialogElement>('closet');
  const [title, tabs, wares, ware, coins, later, done] = ['closet-title', 'tabs', 'wares', 'ware', 'savings', 'later', 'done'].map((id) => el(id));
  const dress = el('dress');
  let choosing = false;
  /** Why there is something to choose. */
  let reason = '';
  let part: Part = PARTS[0];
  /** Tried on, but not paid for. */
  let trial: Item | null = null;

  const look = () => (trial ? withItem(purse.look(), trial.part, trial.item) : purse.look());
  const button = (thing: Item, size: number, press: () => void, label = '') => {
    const made = document.createElement('button');
    made.type = 'button';
    made.append(drawItem(thing, size), label);
    made.addEventListener('click', press);
    return made;
  };

  function draw() {
    const offer = purse.offer();
    board.classList.toggle('choosing', choosing);
    tabs.hidden = choosing;
    // Choosing can wait; the offer does not change.
    later.hidden = !choosing && !offer.length;
    later.textContent = t(choosing ? 'পরে' : 'একটা বেছে নাও!');
    done.textContent = t(choosing ? 'এটাই নেবো!' : 'ঠিক আছে');
    done.toggleAttribute('disabled', choosing && !trial);
    title.textContent = t(choosing ? reason : 'সাজগোজ');
    coins.hidden = choosing || purse.full();
    if (choosing) {
      ware.textContent = t(trial ? 'গাড়িতে পরিয়ে দেখো কেমন লাগে' : 'যেটা ছোঁবে, গাড়িতে পরে দেখাবে');
      wares.replaceChildren(...offer.map((thing) => {
        const made = button(thing, 84, () => {
          trial = thing;
          draw();
        }, t(ITEM_NAMES[thing.part][thing.item]));
        made.setAttribute('aria-pressed', String(trial === thing));
        return made;
      }));
      return;
    }
    drawCoins(coins);
    tabs.replaceChildren(...PARTS.map((each) => {
      const made = button({ part: each, item: itemOf(purse.look(), each) }, 44, () => {
        part = each;
        draw();
      });
      made.ariaLabel = t(PART_NAMES[each]);
      made.setAttribute('aria-pressed', String(each === part));
      return made;
    }));
    const now = itemOf(purse.look(), part);
    const left = PRICE - purse.annas();
    ware.textContent = t(ITEM_NAMES[part][now]) + (left > 0 && !purse.full() ? ` · ${t('আর {n} আনা হলে নতুন সাজ', { n: left })}` : '');
    wares.replaceChildren(...Array.from({ length: ITEMS_EACH + 1 }, (_, item) => {
      const thing = { part, item };
      const made = button(thing, 58, () => {
        purse.putOn(thing);
        on.worn(purse.look());
        draw();
      });
      made.ariaLabel = t(ITEM_NAMES[part][item]);
      made.disabled = !purse.has(thing);
      made.setAttribute('aria-pressed', String(item === now));
      return made;
    }));
  }

  const count = () => (el('owned').textContent = digits(`${purse.count()}/${EVERY}`));
  const open = (shop: boolean, why = 'ষোলো আনা! একটা বেছে নাও') => {
    [choosing, reason] = [shop, why];
    trial = null;
    draw();
    if (!board.open) board.showModal();
    document.documentElement.classList.add('dressing');
  };
  dress.addEventListener('click', () => open(false));
  later.addEventListener('click', () => (choosing ? board.close() : open(true)));
  done.addEventListener('click', () => {
    if (choosing && trial) {
      purse.take(trial);
      part = trial.part;
      on.worn(purse.look());
      on.bought();
      count();
      // See it among the others.
      if (purse.offer().length) return open(true);
      return open(false);
    }
    board.close();
  });
  board.addEventListener('close', () => {
    trial = null;
    document.documentElement.classList.remove('dressing');
  });
  // The race behind the board does not listen to these.
  board.addEventListener('keydown', (e) => e.stopPropagation());
  document.addEventListener('visibilitychange', () => document.hidden && board.close());
  count();

  return {
    /** What the player's own cart is drawn in, with what is being tried on. */
    look,
    choose: () => open(true),
    /** The same, for sixteen annas that nobody had to race for. */
    present: () => open(true, 'উপহার! একটা বেছে নাও'),
    close: () => board.close(),
    isOpen: () => board.open,
  };
}
