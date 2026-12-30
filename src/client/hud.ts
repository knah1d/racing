import type { PredictedRider } from '../net/prediction.ts';
import { TICK_RATE, type CartState } from '../sim/cart.ts';
import type { Track } from '../sim/track.ts';
import { usingTouch } from './input.ts';
import { cssPaint } from './paint.ts';

const el = (id: string) => document.getElementById(id)!;

export function formatTime(ticks: number): string {
  const hundredths = Math.floor((ticks * 100) / TICK_RATE);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(hundredths / 6000)}:${pad(Math.floor(hundredths / 100) % 60)}.${pad(hundredths % 100)}`;
}

export function createHud(track: Track) {
  const [lap, time, kmh, notice, map, gallop, gallopLabel] =
    ['lap', 'time', 'kmh', 'notice', 'map', 'gallop', 'gallop-label'].map(el);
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
    update(cart: CartState, wrongWay: boolean, riders: Map<string, PredictedRider>, selfId: string) {
      updateMap(riders, selfId);
      lap.textContent = cart.lap ? String(cart.lap) : '–';
      time.textContent = formatTime(cart.lapTicks);
      kmh.textContent = String(Math.round(Math.abs(cart.speed) * 3.6));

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
        toast(`Lap ${laps}: ${formatTime(cart.lastLapTicks)}${best && laps > 1 ? ', your best' : ''}`);
      }
      laps = cart.lap;
      const showToast = performance.now() < toastUntil;
      notice.classList.toggle('warning', wrongWay && !showToast);
      if (wrongWay && !showToast) notice.textContent = 'Wrong way';
      notice.hidden = !wrongWay && !showToast;
    },
  };
}
