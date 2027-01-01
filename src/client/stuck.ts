// The graphics chip of a phone or a laptop can get stuck and take the picture with it. The browser brings it back by itself, or refuses to draw for a while.
import { el } from './input.ts';

/** How often to look whether the browser draws again, in ms. */
const LOOK = 4000;
const draws = () => !!document.createElement('canvas').getContext('webgl2');

/** What is said in place of an empty page, and a way out of it. */
export function createStuck() {
  const box = el<HTMLDialogElement>('stuck');
  let looking: ReturnType<typeof setInterval> | undefined;
  box.addEventListener('cancel', (e) => e.preventDefault());
  el('try-again').addEventListener('click', () => location.reload());
  return {
    show() {
      if (box.open) return;
      box.showModal();
      looking = setInterval(() => draws() && location.reload(), LOOK);
    },
    /** The picture is back. */
    hide() {
      clearInterval(looking);
      box.close();
    },
  };
}
