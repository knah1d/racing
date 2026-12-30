import type { Prediction } from '../net/prediction.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { formatGap, formatPlace, formatTime } from './hud.ts';
import { el } from './input.ts';
import { cssPaint } from './paint.ts';
import { t } from './text.ts';

/** Closer than this counts as "nearly", in ticks. */
const NEAR = 6 * TICK_RATE;
/** For whoever was further behind. One at a time. */
const TIPS = [
  'বাঁকের আগে গরুর দম বাঁচাও, সোজা রাস্তায় হাট!',
  'শুরুর ঠিক সময়ে হাট চাপলে গরু উড়াল দেয়!',
  'অন্য গাড়ির ঠিক পেছনে ছুটলে গরুর দম কম যায়!',
];

/** What everybody sees after the finish. Racing again is one tap away. */
export function createResults(on: { again: () => void; menu: () => void }) {
  const [box, verdict, margin, standing, next, again] =
    ['results', 'verdict', 'margin', 'standing', 'next', 'again'].map((id) => el(id));
  let shown = '';
  let tip = 0;

  again.addEventListener('click', on.again);
  el('to-menu').addEventListener('click', on.menu);
  // Not Space: that may still be held from the last gallop.
  addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' || e.repeat || box.hidden || el('menu').hasAttribute('open')) return;
    e.preventDefault();
    on.again();
  });

  return {
    isOpen: () => !box.hidden,
    hide: () => (box.hidden = true),
    show() {
      shown = '';
      tip = (tip + 1) % TIPS.length;
      box.hidden = false;
    },
    /** Call every frame: the others may still be coming in. `outlook` is about the next race. */
    update({ heat, names, riders, selfId, latest }: Prediction, outlook: string) {
      next.textContent = outlook;
      const order = heat.order();
      const over = latest?.over;
      const now = [...order, heat.finished.size, over].join();
      if (now === shown) return;
      shown = now;

      const at = order.indexOf(selfId);
      const other = order[at ? at - 1 : 1];
      const gap = at ? heat.gap(other, selfId) : heat.gap(selfId, other);
      verdict.textContent = at ? t('{place} হয়েছো', { place: formatPlace(at + 1) }) : t('জিতেছো!');
      const about = { name: t(names.get(other) ?? ''), gap: formatGap(gap ?? 0) };
      if (!at) margin.textContent = gap === null ? '' : t('{name} {gap} সেকেন্ড পেছনে', about);
      else if (gap !== null && gap < NEAR) margin.textContent = t('আর {gap} সেকেন্ড হলেই {name}কে ধরতে!', about);
      else margin.textContent = t(TIPS[tip]);

      standing.replaceChildren(...order.map((id, i) => {
        const row = document.createElement('li');
        const time = heat.finished.get(id);
        for (const text of [formatPlace(i + 1), t(names.get(id)!), time !== undefined ? formatTime(time) : t(over ? 'শেষ হয়নি' : 'আসছে…')]) {
          row.append(Object.assign(document.createElement('span'), { textContent: text }));
        }
        row.classList.toggle('self', id === selfId);
        row.style.setProperty('--paint', cssPaint(riders.get(id)!.slot));
        return row;
      }));
    },
  };
}
