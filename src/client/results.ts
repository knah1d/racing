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

/** What there is to say in place of the usual words: about a ghost, or about whoever had to be paid back. */
export interface Words {
  verdict?: string;
  margin?: string;
  /** What cost the player the race. */
  reason?: string;
  /** Whom the winner wants to know about, if not the one who came second. */
  rival?: string;
  /** What the button to race again says, and the one to send this lap. */
  again?: string;
  send?: string;
}

/** What everybody sees after the finish. Racing again is one tap away. */
export function createResults(on: { again: () => void; menu: () => void; choose: () => void; send: (button: HTMLElement) => void }) {
  const [box, verdict, margin, reason, standing, next, again] =
    ['results', 'verdict', 'margin', 'reason', 'standing', 'next', 'again'].map((id) => el(id));
  const send = el('send');
  let shown = '';
  let paid = '';
  let tip = 0;
  let words: Words = {};

  // Only what was also pressed here counts: a thumb coming off the gallop button is lifted right over "again".
  let pressed = false;
  box.addEventListener('pointerdown', () => (pressed = true));
  box.addEventListener('click', (e) => {
    if (e.detail && !pressed) e.stopPropagation();
    pressed = false;
  }, true);
  again.addEventListener('click', on.again);
  el('to-menu').addEventListener('click', on.menu);
  el('choose').addEventListener('click', on.choose);
  send.addEventListener('click', () => on.send(send));
  // Not Space: that may still be held from the last gallop.
  addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' || e.repeat || box.hidden || el('menu').hasAttribute('open')) return;
    e.preventDefault();
    on.again();
  });

  return {
    isOpen: () => !box.hidden,
    hide: () => (box.hidden = true),
    /** `pay` is what the race just earned. */
    show(about: Words = {}, pay = 0) {
      words = about;
      el('earned').textContent = t('+{n} আনা', { n: pay });
      drawCoins(el('coins'), pay);
      paid = '';
      reason.textContent = words.reason ?? '';
      again.textContent = words.again ?? t('আবার!');
      send.hidden = !words.send;
      send.textContent = words.send ?? '';
      delete send.dataset.label;
      shown = '';
      tip = (tip + 1) % TIPS.length;
      box.hidden = false;
    },
    /** Call every frame: the others may still be coming in. `outlook` is about the next race, and `nameOf` says what to call somebody. */
    update({ heat, riders, selfId, latest, track }: Prediction, outlook: string, nameOf: (id: string) => string) {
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
      const other = (!at && words.rival) || order[at ? at - 1 : 1];
      const gap = at ? heat.gap(other, selfId) : heat.gap(selfId, other);
      verdict.textContent = at ? t('{place} হয়েছো', { place: formatPlace(at + 1) }) : t('জিতেছো!');
      const about = { name: other ? nameOf(other) : '', gap: formatGap(gap ?? 0) };
      if (!at) margin.textContent = gap === null ? '' : t('{name} {gap} সেকেন্ড পেছনে', about);
      else if (gap !== null && gap < NEAR) margin.textContent = t('আর {gap} সেকেন্ড হলেই {name}কে ধরতে!', about);
      // Whoever knows what cost them the race needs no other advice.
      else margin.textContent = words.reason ? '' : t((track.bank ? RIVER_TIPS : track.treats ? FAIR_TIPS : TIPS)[tip]);

      // Between two it is a duel.
      if (latest && order.length === 2) verdict.textContent += ` ${digits(`${wins(selfId)}–${wins(other)}`)}`;
      if (words.verdict) verdict.textContent = words.verdict;
      if (words.margin) margin.textContent = words.margin;

      standing.replaceChildren(...order.map((id, i) => {
        const row = document.createElement('li');
        const time = heat.finished.get(id);
        for (const text of [formatPlace(i + 1), nameOf(id), time !== undefined ? formatTime(time) : t(over ? 'শেষ হয়নি' : 'আসছে…')]) {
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
