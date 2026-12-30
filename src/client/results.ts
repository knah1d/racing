import type { Prediction } from '../net/prediction.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { drawCoins, purse } from './closet.ts';
import { formatGap, formatPlace, formatTime } from './hud.ts';
import { el } from './input.ts';
import { cssPaint } from './paint.ts';
import { digits, t } from './text.ts';

/** Closer than this counts as "nearly", in ticks. */
export const NEAR = 6 * TICK_RATE;
/** For whoever was further behind. One at a time. */
const TIPS = [
  'বাঁকের আগে গরুর দম বাঁচাও, সোজা রাস্তায় হাট!',
  'শুরুর ঠিক সময়ে হাট চাপলে গরু উড়াল দেয়!',
  'অন্য গাড়ির ঠিক পেছনে ছুটলে গরুর দম কম যায়!',
];

const RIVER_TIPS = [
  'গাঢ় বালি ধরে চলো, সাদা বালিতে গাড়ি আটকায়!',
  'উল্টা হাওয়ায় অন্য গাড়ির ঠিক পেছনে লুকাও!',
  'সাঁকো থেকে পানিতে পড়লে ৩ সেকেন্ড শেষ!',
];

const FAIR_TIPS = [
  'ঘাস ধরলে দম বাড়ে, সোজা রাস্তায় সেই দমে হাট!',
  'এক আঁটি ঘাস একজনই পায়, আগে গিয়ে ধরো!',
  'বাঁকে ভেতর দিক ধরে থাকো, পাশ কাটতে দিও না!',
];

/** What there is to say about the ghost, in place of the usual words; and what the button to send this lap says. */
export interface Words {
  verdict?: string;
  margin?: string;
  send?: string;
}

/** What everybody sees after the finish. Racing again is one tap away. */
export function createResults(on: { again: () => void; menu: () => void; choose: () => void; send: (button: HTMLElement, name: string) => void }) {
  const [box, verdict, margin, standing, next, again] =
    ['results', 'verdict', 'margin', 'standing', 'next', 'again'].map((id) => el(id));
  const [send, challenger] = [el('send'), el<HTMLInputElement>('challenger')];
  let shown = '';
  let paid = '';
  let tip = 0;
  let words: Words = {};
  let known = false;

  again.addEventListener('click', on.again);
  el('to-menu').addEventListener('click', on.menu);
  el('choose').addEventListener('click', on.choose);
  send.addEventListener('click', () => {
    if (!known && challenger.hidden) {
      // A friend wants to know whose ghost it is. Asked once, and it may stay empty.
      challenger.hidden = false;
      standing.hidden = true;
      challenger.focus();
      return;
    }
    known = true;
    on.send(send, challenger.value);
  });
  challenger.addEventListener('keydown', (e) => {
    // Enter ends the name; it does not start a race.
    e.stopPropagation();
    if (e.key === 'Enter') challenger.blur();
  });
  // Not Space: that may still be held from the last gallop.
  addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' || e.repeat || box.hidden || el('menu').hasAttribute('open')) return;
    e.preventDefault();
    on.again();
  });

  return {
    isOpen: () => !box.hidden,
    hide: () => (box.hidden = true),
    /** `named` when the player has given a name before; `pay` is what the race just earned. */
    show(about: Words = {}, named = true, pay = 0) {
      words = about;
      el('earned').textContent = t('+{n} আনা', { n: pay });
      drawCoins(el('coins'), pay);
      paid = '';
      send.hidden = !words.send;
      send.textContent = words.send ?? '';
      delete send.dataset.label;
      known = named;
      challenger.hidden = true;
      standing.hidden = false;
      shown = '';
      tip = (tip + 1) % TIPS.length;
      box.hidden = false;
    },
    /** Call every frame: the others may still be coming in. `outlook` is about the next race. */
    update({ heat, names, riders, selfId, latest, track }: Prediction, outlook: string) {
      next.textContent = outlook;
      const left = `${purse.annas()} ${purse.offer().length}`;
      if (left !== paid) {
        // Something was bought since.
        if (paid) drawCoins(el('coins'));
        paid = left;
        el('choose').hidden = !purse.offer().length;
        el('purse').hidden = purse.full();
      }
      const order = heat.order();
      const over = latest?.over;
      const wins = (id: string) => latest?.riders.get(id)?.wins ?? 0;
      const now = [...order, heat.finished.size, over, ...order.map(wins)].join();
      if (now === shown) return;
      shown = now;

      const at = order.indexOf(selfId);
      const other = order[at ? at - 1 : 1];
      const gap = at ? heat.gap(other, selfId) : heat.gap(selfId, other);
      verdict.textContent = at ? t('{place} হয়েছো', { place: formatPlace(at + 1) }) : t('জিতেছো!');
      const about = { name: t(names.get(other) ?? ''), gap: formatGap(gap ?? 0) };
      if (!at) margin.textContent = gap === null ? '' : t('{name} {gap} সেকেন্ড পেছনে', about);
      else if (gap !== null && gap < NEAR) margin.textContent = t('আর {gap} সেকেন্ড হলেই {name}কে ধরতে!', about);
      else margin.textContent = t((track.bank ? RIVER_TIPS : track.treats ? FAIR_TIPS : TIPS)[tip]);

      // Between two it is a duel.
      if (latest && order.length === 2) verdict.textContent += ` ${digits(`${wins(selfId)}–${wins(other)}`)}`;
      if (words.verdict) verdict.textContent = words.verdict;
      if (words.margin) margin.textContent = words.margin;

      standing.replaceChildren(...order.map((id, i) => {
        const row = document.createElement('li');
        const time = heat.finished.get(id);
        for (const text of [formatPlace(i + 1), t(names.get(id)!), time !== undefined ? formatTime(time) : t(over ? 'শেষ হয়নি' : 'আসছে…')]) {
          row.append(Object.assign(document.createElement('span'), { textContent: text }));
        }
        if (latest && order.length > 2) row.append(Object.assign(document.createElement('b'), { textContent: t('{n} জয়', { n: wins(id) }) }));
        row.classList.toggle('self', id === selfId);
        row.style.setProperty('--paint', cssPaint(riders.get(id)!.slot));
        return row;
      }));
    },
  };
}
