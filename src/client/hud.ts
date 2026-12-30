import { TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import type { PredictedRider } from '../net/prediction.ts';
import { cssPaint } from './paint.ts';
import type { Track } from '../sim/track.ts';

const el = (id: string) => document.getElementById(id)!;

function formatTime(ticks: number): string {
  const hundredths = Math.floor((ticks * 100) / TICK_RATE);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(hundredths / 6000)}:${pad(Math.floor(hundredths / 100) % 60)}.${pad(hundredths % 100)}`;
}

export function createHud(track: Track) {
  const [lap, time, last, best, kmh, notice, controls, map, breath, breathLabel, breathBar] =
    ['lap', 'time', 'last', 'best', 'kmh', 'notice', 'controls', 'map', 'breath', 'breath-label', 'breath-bar'].map(el);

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

  return (cart: CartState, input: CartInput, wrongWay: boolean, riders: Map<string, PredictedRider>, selfId: string) => {
    updateMap(riders, selfId);
    lap.textContent = cart.lap ? String(cart.lap) : '–';
    time.textContent = formatTime(cart.lapTicks);
    last.textContent = cart.lastLapTicks ? formatTime(cart.lastLapTicks) : '–';
    best.textContent = cart.bestLapTicks ? formatTime(cart.bestLapTicks) : '–';
    kmh.textContent = String(Math.round(Math.abs(cart.speed) * 3.6));
    breathBar.style.transform = `scaleX(${cart.stamina})`;
    breath.classList.toggle('low', cart.winded || cart.stamina < 0.2);
    breathLabel.textContent = cart.winded ? 'Out of breath' : 'Oxen’s breath';
    notice.hidden = !wrongWay;
    notice.textContent = 'Wrong way';
    if (input.urge) controls.classList.add('used');
  };
}

/** The panel showing who is here and how to invite others. */
export function createRoomPanel() {
  const [status, list, invite] = ['status', 'riders', 'invite'].map(el);
  invite.addEventListener('click', async () => {
    invite.blur();
    const link = `${location.origin}${location.pathname}${location.hash}`;
    try {
      await navigator.clipboard.writeText(link);
      invite.textContent = 'Link copied';
      setTimeout(() => (invite.textContent = 'Copy invite link'), 2000);
    } catch {
      // Browsers only allow clipboard access on secure pages.
      prompt('Copy this link:', link);
    }
  });
  let shown = '';
  return {
    setStatus(text: string, canInvite: boolean) {
      status.textContent = text;
      invite.hidden = !canInvite;
    },
    showRiders(riders: Map<string, PredictedRider>, selfId: string) {
      const sorted = [...riders].sort(([, a], [, b]) => a.slot - b.slot);
      const key = sorted.map(([id, r]) => id + r.slot).join();
      if (key === shown) return;
      shown = key;
      list.replaceChildren(...sorted.map(([id, { slot }]) => {
        const item = document.createElement('li');
        item.textContent = id === selfId ? `Driver ${slot + 1} (you)` : `Driver ${slot + 1}`;
        item.style.setProperty('--paint', cssPaint(slot));
        return item;
      }));
    },
  };
}
