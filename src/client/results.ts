import type { Prediction } from '../net/prediction.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { formatGap, formatPlace, formatTime } from './hud.ts';
import { cssPaint } from './paint.ts';

const el = (id: string) => document.getElementById(id)!;

/** Closer than this counts as "nearly", in ticks. */
const NEAR = 6 * TICK_RATE;

/** What everybody sees after the finish. Racing again is one tap away. */
export function createResults(on: { again: () => void; menu: () => void }) {
  const [box, verdict, margin, standing, next, again] =
    ['results', 'verdict', 'margin', 'standing', 'next', 'again'].map(el);
  let shown = '';

  again.addEventListener('click', on.again);
  el('to-menu').addEventListener('click', on.menu);
  // Not Space: that may still be held from the last gallop.
  addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' || e.repeat || box.hidden || el('menu').hasAttribute('open')) return;
    e.preventDefault();
    on.again();
  });

  function setVisible(visible: boolean) {
    box.hidden = !visible;
    document.documentElement.classList.toggle('finished', visible);
  }

  return {
    isOpen: () => !box.hidden,
    hide: () => setVisible(false),
    show() {
      shown = '';
      setVisible(true);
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
      verdict.textContent = at ? `${formatPlace(at + 1)} হয়েছো` : 'জিতেছো!';
      if (!at) margin.textContent = gap === null ? '' : `${names.get(other)} ${formatGap(gap)} সেকেন্ড পেছনে`;
      else if (gap !== null && gap < NEAR) margin.textContent = `আর ${formatGap(gap)} সেকেন্ড হলেই ${names.get(other)}কে ধরতে!`;
      else margin.textContent = 'বাঁকের আগে গরুর দম বাঁচাও, সোজা রাস্তায় হাট!';

      standing.replaceChildren(...order.map((id, i) => {
        const row = document.createElement('li');
        const time = heat.finished.get(id);
        for (const text of [formatPlace(i + 1), names.get(id)!, time !== undefined ? formatTime(time) : over ? 'শেষ হয়নি' : 'আসছে…']) {
          row.append(Object.assign(document.createElement('span'), { textContent: text }));
        }
        row.classList.toggle('self', id === selfId);
        row.style.setProperty('--paint', cssPaint(riders.get(id)!.slot));
        return row;
      }));
    },
  };
}
