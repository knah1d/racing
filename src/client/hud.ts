import type { PredictedRider, Prediction } from '../net/prediction.ts';
import { TICK_RATE, type CartState } from '../sim/cart.ts';
import { timeAt } from '../sim/ghost.ts';
import { progress } from '../sim/heat.ts';
import { OVER, REFILL } from '../sim/fair.ts';
import { FORD, WIND } from '../sim/river.ts';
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

const ENDINGS = { bn: ['ম', 'য়', 'য়', 'র্থ', 'ম', 'ষ্ঠ', 'ম', 'ম', 'ম', 'ম'], en: ['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'th', 'th', 'th'] };
/** ১ম, ২য়, ৩য়, ৪র্থ */
export const formatPlace = (place: number) => digits(place) + ENDINGS[language][place - 1];

/** The longer side of a map, in its own units: metres in the village. */
const MAP = 246;

/** Drawn on a map of this road: the line where the race starts and ends, a flag outside of it, and an arrow the way everybody goes. */
function markStart(track: Track, scale: number, middleX: number, middleY: number): string {
  const [{ tx, tz }] = track.samples;
  const [x, z] = [track.samples[0].x * scale, track.samples[0].z * scale];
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

export function createHud() {
  const [lap, time, kmh, gap, ghostGap, place, count, notice, map, gallop, gallopLabel] =
    ['lap', 'time', 'kmh', 'gap', 'ghost-gap', 'place', 'count', 'notice', 'map', 'gallop', 'gallop-label'].map((id) => el(id));
  const breath = gallop.querySelector<SVGCircleElement>('.breath')!;

  let track: Track;
  let scale = 1;
  let ghostDot: SVGCircleElement;
  const dots = new Map<string, SVGCircleElement>();

  function drawMap() {
    // Seen from above with +z up the screen, +x points left, so both axes flip.
    const [xs, ys] = [track.samples.map((s) => -s.x), track.samples.map((s) => -s.z)];
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    const [wide, high] = [Math.max(...xs) - left, Math.max(...ys) - top];
    scale = MAP / Math.max(wide, high);
    const [x, y, w, h] = [left, top, wide, high].map((n) => n * scale);
    map.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
    const line = (from: number, to: number) => `M${xs.slice(from, to).map((x, i) => `${(x * scale).toFixed(1)} ${(ys[from + i] * scale).toFixed(1)}`).join('L')}`;
    const stretch = ({ along, length }: { along: number; length: number }) => line(Math.round((along - length) / track.spacing), Math.round((along + length) / track.spacing) + 1);
    const path = `${line(0, xs.length)}Z`;
    // Three streaks the way the wind blows, where the arrow of the start is not in the way.
    const streaks = 'M0 40V-34M-13 -22L0 -38L13 -22M-20 30V-4M20 30V-4';
    const wind = `<g transform="translate(${x + w / 2} ${y + h * 0.27}) rotate(${(-WIND * 180) / Math.PI}) scale(0.8)"><path class="edge" d="${streaks}"/><path class="wind" d="${streaks}"/></g>`;
    map.innerHTML = `<path class="edge" d="${path}"/><path class="road" d="${path}"/>`
      + (track.bank ? `<path class="ford" d="${stretch({ along: FORD.along, length: FORD.half * 1.6 })}"/>${wind}` : `<path class="mud" d="${(track.mud ?? []).map(stretch).join('')}"/>`)
      + (track.treats ?? []).map(({ along, side }) => {
        const s = track.samples[Math.round(along / track.spacing)];
        return `<circle class="treat" r="8" cx="${-(s.x - s.tz * side * OVER) * scale}" cy="${-(s.z + s.tx * side * OVER) * scale}"/>`;
      }).join('')
      + `${markStart(track, scale, x + w / 2, y + h / 2)}<circle class="ghost" r="8"/>`;
    ghostDot = map.querySelector('.ghost')!;
    dots.clear();
  }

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
      dot.setAttribute('cx', String(-cart.x * scale));
      dot.setAttribute('cy', String(-cart.z * scale));
    }
  }

  /** How far the ghost is. The place on the road counts, not where it is at this moment. */
  function updateGhost({ heat, ghost, selfId, self }: Prediction, spirit: CartState | null) {
    ghostDot.style.display = spirit ? '' : 'none';
    if (spirit) {
      ghostDot.setAttribute('cx', String(-spirit.x * scale));
      ghostDot.setAttribute('cy', String(-spirit.z * scale));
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
  let ate = 0;
  let label = '';
  const toast = (text: string) => {
    notice.textContent = text;
    toastUntil = performance.now() + 3000;
  };

  return {
    /** Draws the map of the road, with its mud or its ford. */
    setTrack(next: Track) {
      track = next;
      drawMap();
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

      // For a moment after a bundle of grass.
      const fed = cart.chew > REFILL - TICK_RATE;
      gallop.classList.toggle('fed', fed);
      if (cart.ate > ate && cart.chew && usingTouch()) navigator.vibrate?.(35);
      ate = cart.ate;

      const say = fed ? 'মজা!' : cart.winded ? 'ক্লান্ত' : urging && cart.stamina < LAST_BREATH ? 'ছাড়ো!' : 'হাট!';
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
