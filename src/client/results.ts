import type { PredictedRider } from '../net/prediction.ts';
import { TICK_RATE } from '../sim/cart.ts';
import type { Heat } from '../sim/heat.ts';
import { TOP_LEVEL } from '../sim/rivals.ts';
import { bangla, formatGap, formatPlace, formatTime } from './hud.ts';
import { cssPaint } from './paint.ts';

const el = (id: string) => document.getElementById(id)!;

/** Closer than this counts as "nearly", in ticks. */
const NEAR = 6 * TICK_RATE;

/** What everybody sees after the finish. Racing again is one tap away. */
export function createResults(on: { again: () => void; menu: () => void }) {
  const [box, verdict, margin, standing, levelLine, again] =
    ['results', 'verdict', 'margin', 'standing', 'level', 'again'].map(el);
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
    show(before: number, after: number) {
      const outlook =
        after > before ? ': পরের দৌড় আরও কঠিন'
        : after < before ? ': পরের দৌড় একটু সহজ'
        : after === TOP_LEVEL ? ': সবচেয়ে কঠিন'
        : '';
      levelLine.textContent = `লেভেল ${bangla(after)}${outlook}`;
      shown = '';
      setVisible(true);
    },
    /** Call every frame: the others may still be coming in. */
    update(heat: Heat, names: ReadonlyMap<string, string>, riders: ReadonlyMap<string, PredictedRider>, selfId: string) {
      const order = heat.order();
      const now = [...order, heat.finished.size].join();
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
        for (const text of [formatPlace(i + 1), names.get(id)!, time === undefined ? 'আসছে…' : formatTime(time)]) {
          row.append(Object.assign(document.createElement('span'), { textContent: text }));
        }
        row.classList.toggle('self', id === selfId);
        row.style.setProperty('--paint', cssPaint(riders.get(id)!.slot));
        return row;
      }));
    },
  };
}
