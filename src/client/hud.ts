import type { PredictedRider, Prediction } from '../net/prediction.ts';
import { TICK_RATE, type CartState } from '../sim/cart.ts';
import { timeAt } from '../sim/ghost.ts';
import { progress } from '../sim/heat.ts';
import type { Patch } from '../sim/mud.ts';
import type { Track } from '../sim/track.ts';
import { el, usingTouch } from './input.ts';
import { cssPaint } from './paint.ts';
import { digits, language, t } from './text.ts';

/** Breath at which it is time to let go. The dark part of the rim ends here too. */
const LAST_BREATH = 0.18;

/** Minutes, seconds and tenths. */
export function formatTime(ticks: number): string {
  const tenths = Math.floor((ticks * 10) / TICK_RATE);
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, '0');
  return digits(`${Math.floor(tenths / 600)}:${seconds}.${tenths % 10}`);
}

export const formatGap = (ticks: number) => digits((ticks / TICK_RATE).toFixed(1));

const ENDINGS = { bn: ['ম', 'য়', 'য়', 'র্থ'], en: ['st', 'nd', 'rd', 'th'] };
/** ১ম, ২য়, ৩য়, ৪র্থ */
export const formatPlace = (place: number) => digits(place) + ENDINGS[language][place - 1];

/** Drawn on a map of this road: the line where the race starts and ends, a flag outside of it, and an arrow the way everybody goes. */
function markStart(track: Track, middleX: number, middleY: number): string {
  const [{ x, z, tx, tz }] = track.samples;
  // Along the arrow is to the right here, before it is turned.
  const out = (middleX + x) * tz - (middleY + z) * tx > 0 ? -1 : 1;
  const checks = Array.from({ length: 12 }, (_, i) => (i + Math.floor(i / 4)) % 2 ? '' : `M${(i % 4) * 10} ${Math.floor(i / 4) * 9 - 48}h10v9h-10z`);
  return `<g transform="translate(${-x} ${-z}) rotate(${(Math.atan2(-tz, -tx) * 180) / Math.PI})"><path class="line" d="M0 -15V15"/><path class="way" d="M-2 ${-28 * out}m0 -5h20v-8l22 13l-22 13v-8h-20z"/></g>`
    + `<g class="flag" transform="translate(${-x + tz * 20 * out} ${-z - tx * 20 * out}) scale(${tz * out < 0 ? -1 : 1} 1)"><path class="pole" d="M0 4V-48"/><path class="cloth" d="M0 -48h40v27h-40z"/><path class="checks" d="${checks.join('')}"/></g>`;
}

/** Painted lettering is slow to draw, so only when it changes. */
function write(on: HTMLElement, text: string): void {
  if (on.textContent !== text) on.textContent = text;
}

export function createHud(track: Track) {
  const [lap, time, kmh, gap, ghostGap, place, count, notice, map, gallop, gallopLabel] =
    ['lap', 'time', 'kmh', 'gap', 'ghost-gap', 'place', 'count', 'notice', 'map', 'gallop', 'gallop-label'].map((id) => el(id));
  const breath = gallop.querySelector<SVGCircleElement>('.breath')!;

  // Seen from above with +z up the screen, +x points left, so both axes flip.
  const xs = track.samples.map((s) => -s.x);
  const ys = track.samples.map((s) => -s.z);
  const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
  const [wide, high] = [Math.max(...xs) - minX, Math.max(...ys) - minY];
  map.setAttribute('viewBox', `${minX} ${minY} ${wide} ${high}`);
  const path = `M${xs.map((x, i) => `${x.toFixed(1)} ${ys[i].toFixed(1)}`).join('L')}Z`;
  map.innerHTML = `<path class="edge" d="${path}"/><path class="road" d="${path}"/><path class="mud"/>${markStart(track, minX + wide / 2, minY + high / 2)}<circle class="ghost" r="8"/>`;
  const ghostDot = map.querySelector<SVGCircleElement>('.ghost')!;
  const dots = new Map<string, SVGCircleElement>();

  function updateMap(riders: Map<string, PredictedRider>, selfId: string) {
    for (const [id, dot] of dots) {
      if (riders.has(id)) continue;
      dot.remove();
      dots.delete(id);
    }
    for (const [id, { cart, slot }] of riders) {
      let dot = dots.get(id);
      if (!dot) {
        dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('r', id === selfId ? '11' : '9');
        dot.style.fill = cssPaint(slot);
        dot.classList.toggle('self', id === selfId);
        // Your own dot stays on top.
        if (id === selfId) map.append(dot);
        else map.insertBefore(dot, map.querySelector('.self'));
        dots.set(id, dot);
      }
      dot.setAttribute('cx', String(-cart.x));
      dot.setAttribute('cy', String(-cart.z));
    }
  }

  /** How far the ghost is. The place on the road counts, not where it is at this moment. */
  function updateGhost({ heat, ghost, selfId, self }: Prediction, spirit: CartState | null) {
    ghostDot.style.display = spirit ? '' : 'none';
    if (spirit) {
      ghostDot.setAttribute('cx', String(-spirit.x));
      ghostDot.setAttribute('cy', String(-spirit.z));
    }
    // The first metres say nothing yet.
    ghostGap.hidden = !ghost || heat.clock < 3 * TICK_RATE;
    if (!ghost || ghostGap.hidden) return;
    const finish = heat.finished.get(selfId);
    const behind = finish === undefined ? heat.clock - timeAt(ghost, progress(track, self!.cart)) : finish - ghost.time;
    ghostGap.classList.toggle('ahead', behind < 0);
    write(ghostGap, t(behind < 0 ? 'পেছনে {name} {gap}' : 'সামনে {name} {gap}', { name: t(ghost.name), gap: formatGap(Math.abs(behind)) }));
  }

  /** Your place, and how far the next cart is: the one to catch, or the one catching you. */
  function updateRace({ heat, names, selfId }: Prediction) {
    const order = heat.order();
    const at = order.indexOf(selfId);
    write(place, formatPlace(at + 1));
    const other = order[at ? at - 1 : 1];
    const ticks = at ? heat.gap(other, selfId) : heat.gap(selfId, other);
    write(gap, ticks === null ? '' : t(at ? 'সামনে {name} {gap}' : 'পেছনে {name} {gap}', { name: t(names.get(other)!), gap: formatGap(ticks) }));

    const called = heat.count > 3 || heat.clock > TICK_RATE ? '' : heat.count ? digits(heat.count) : t('হাট!');
    if (count.textContent === called) return;
    count.hidden = !called;
    // A new element each time, so every number lands afresh.
    count.replaceChildren(Object.assign(document.createElement('b'), { textContent: called }));
  }

  let toastUntil = 0;
  let laps = 0;
  let winded = false;
  let label = '';
  const toast = (text: string) => {
    notice.textContent = text;
    toastUntil = performance.now() + 3000;
  };

  return {
    /** Marks the muddy stretches on the map. */
    setMud(mud: readonly Patch[] = []) {
      const stretches = mud.map(({ along, length }) => {
        const [from, to] = [along - length, along + length].map((m) => Math.round(m / track.spacing));
        return `M${xs.slice(from, to + 1).map((x, i) => `${x.toFixed(1)} ${ys[from + i].toFixed(1)}`).join('L')}`;
      });
      map.querySelector('.mud')!.setAttribute('d', stretches.join(''));
    },
    /** Shows a message for a few seconds. */
    toast,
    /** `news` stays up for as long as it is given. */
    update(race: Prediction, wrongWay: boolean, news: string, urging: boolean, spirit: CartState | null) {
      const { heat, riders, selfId, self } = race;
      const { cart } = self!;
      updateMap(riders, selfId);
      place.hidden = gap.hidden = !race.running;
      updateRace(race);
      updateGhost(race, spirit);
      // A single lap needs no counting. While waiting, the last race says nothing about the next.
      lap.parentElement!.hidden = heat.laps === 1 || !race.running || !!race.latest?.over;
      write(lap, digits(`${Math.min(heat.laps, Math.max(1, cart.lap))}/${heat.laps}`));
      write(time, formatTime(heat.finished.get(selfId) ?? Math.max(0, heat.clock)));
      write(kmh, digits(Math.round(Math.abs(cart.speed) * 3.6)));

      // In steps of half a percent, to redraw no more than can be seen.
      const left = `${Math.round(cart.stamina * 200) / 2} 100`;
      if (breath.style.strokeDasharray !== left) breath.style.strokeDasharray = left;
      gallop.classList.toggle('low', cart.winded || cart.stamina < LAST_BREATH);
      gallop.classList.toggle('winded', cart.winded);
      gallop.classList.toggle('sheltered', cart.shelter > 0.5 && !cart.winded);
      if (cart.winded !== winded) {
        winded = cart.winded;
        if (winded && usingTouch()) navigator.vibrate?.([40, 60, 40]);
      }

      const say = cart.winded ? 'ক্লান্ত' : urging && cart.stamina < LAST_BREATH ? 'ছাড়ো!' : 'হাট!';
      if (say !== label) gallopLabel.textContent = t((label = say));

      if (cart.lap > laps && laps > 0) {
        if (cart.lap <= heat.laps) toast(cart.lap === heat.laps ? t('শেষ পাক!') : t('পাক {n}', { n: cart.lap }));
      }
      laps = cart.lap;
      const showToast = performance.now() < toastUntil;
      notice.classList.toggle('warning', wrongWay && !showToast);
      if (!showToast) write(notice, wrongWay ? t('উল্টা দিকে যাচ্ছো!') : news);
      notice.hidden = !notice.textContent;
    },
  };
}
