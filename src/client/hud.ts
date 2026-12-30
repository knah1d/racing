import type { PredictedRider, Prediction } from '../net/prediction.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { LAPS, type Heat } from '../sim/heat.ts';
import type { Track } from '../sim/track.ts';
import { usingTouch } from './input.ts';
import { cssPaint } from './paint.ts';

const el = (id: string) => document.getElementById(id)!;

/** Writes numbers with Bangla digits. */
export const bangla = (text: string | number) => String(text).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);

/** Minutes, seconds and tenths. */
export function formatTime(ticks: number): string {
  const tenths = Math.floor((ticks * 10) / TICK_RATE);
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, '0');
  return bangla(`${Math.floor(tenths / 600)}:${seconds}.${tenths % 10}`);
}

export const formatGap = (ticks: number) => bangla((ticks / TICK_RATE).toFixed(1));

/** ১ম, ২য়, ৩য়… */
export const formatPlace = (place: number) => bangla(place) + (['ম', 'য়', 'য়', 'র্থ', 'ম', 'ষ্ঠ', 'ম', 'ম'][place - 1] ?? '');

export function createHud(track: Track) {
  const [lap, time, kmh, speed, gap, place, count, notice, map, gallop, gallopLabel] =
    ['lap', 'time', 'kmh', 'speed', 'gap', 'place', 'count', 'notice', 'map', 'gallop', 'gallop-label'].map(el);
  const breath = gallop.querySelector<SVGCircleElement>('.breath')!;

  // Seen from above with +z up the screen, +x points left, so both axes flip.
  const xs = track.samples.map((s) => -s.x);
  const ys = track.samples.map((s) => -s.z);
  const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
  map.setAttribute('viewBox', `${minX} ${minY} ${Math.max(...xs) - minX} ${Math.max(...ys) - minY}`);
  const path = `M${xs.map((x, i) => `${x.toFixed(1)} ${ys[i].toFixed(1)}`).join('L')}Z`;
  map.innerHTML = `<path class="edge" d="${path}"/><path class="road" d="${path}"/>`;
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
        dot.setAttribute('r', '7');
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

  /** Your place, and how far the next cart is: the one to catch, or the one catching you. */
  function updateRace(heat: Heat, names: ReadonlyMap<string, string>, selfId: string) {
    const order = heat.order();
    const at = order.indexOf(selfId);
    place.textContent = formatPlace(at + 1);
    const other = order[at ? at - 1 : 1];
    const ticks = at ? heat.gap(other, selfId) : heat.gap(selfId, other);
    gap.textContent = ticks === null ? '' : `${at ? 'সামনে' : 'পেছনে'} ${names.get(other)} ${formatGap(ticks)}`;

    const called = heat.count > 3 || heat.clock > TICK_RATE ? '' : heat.count ? bangla(heat.count) : 'হাট!';
    if (count.textContent === called) return;
    count.hidden = !called;
    // A new element each time, so every number lands afresh.
    count.replaceChildren(Object.assign(document.createElement('b'), { textContent: called }));
  }

  let toastUntil = 0;
  let laps = 0;
  let winded = false;
  const toast = (text: string) => {
    notice.textContent = text;
    toastUntil = performance.now() + 3000;
  };

  return {
    /** Shows a message for a few seconds. */
    toast,
    /** `contest` is there when the drive is a race with places and a finish. */
    update({ riders, selfId, self }: Prediction, wrongWay: boolean, contest: { heat: Heat; names: ReadonlyMap<string, string> } | null) {
      const { cart } = self!;
      updateMap(riders, selfId);
      place.hidden = gap.hidden = !contest;
      speed.hidden = !!contest;
      if (contest) {
        const { heat, names } = contest;
        updateRace(heat, names, selfId);
        lap.textContent = bangla(`${Math.min(LAPS, Math.max(1, cart.lap))}/${LAPS}`);
        time.textContent = formatTime(heat.finished.get(selfId) ?? Math.max(0, heat.clock));
      } else {
        count.hidden = true;
        lap.textContent = cart.lap ? bangla(cart.lap) : '–';
        time.textContent = formatTime(cart.lapTicks);
      }
      kmh.textContent = bangla(Math.round(Math.abs(cart.speed) * 3.6));

      breath.style.strokeDasharray = `${cart.stamina * 100} 100`;
      gallop.classList.toggle('low', cart.winded || cart.stamina < 0.2);
      gallop.classList.toggle('winded', cart.winded);
      if (cart.winded !== winded) {
        winded = cart.winded;
        gallopLabel.textContent = winded ? 'ক্লান্ত' : 'হাট!';
        if (winded && usingTouch()) navigator.vibrate?.([40, 60, 40]);
      }

      if (cart.lap > laps && laps > 0) {
        const best = cart.lastLapTicks === cart.bestLapTicks;
        if (!contest) toast(`পাক ${bangla(laps)}: ${formatTime(cart.lastLapTicks)}${best && laps > 1 ? ', তোমার সেরা' : ''}`);
        else if (cart.lap <= LAPS) toast(cart.lap === LAPS ? 'শেষ পাক!' : `পাক ${bangla(cart.lap)}`);
      }
      laps = cart.lap;
      const showToast = performance.now() < toastUntil;
      notice.classList.toggle('warning', wrongWay && !showToast);
      if (wrongWay && !showToast) notice.textContent = 'উল্টা দিকে যাচ্ছো!';
      notice.hidden = !wrongWay && !showToast;
    },
  };
}
