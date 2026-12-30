import type { CartInput } from '../sim/cart.ts';

const down = new Set<string>();
const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight',
]);

let resetPressed = false;

export function listenForKeys(): void {
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyR' && !e.repeat) resetPressed = true;
    if (!GAME_KEYS.has(e.code)) return;
    down.add(e.code);
    e.preventDefault();
  });
  addEventListener('keyup', (e) => down.delete(e.code));
  addEventListener('blur', () => down.clear());
}

const held = (...codes: string[]) => (codes.some((c) => down.has(c)) ? 1 : 0);

/** Call once per tick: a press of R counts for one tick only. */
export function readInput(): CartInput {
  const reset = resetPressed;
  resetPressed = false;
  return {
    throttle: held('KeyW', 'ArrowUp'),
    brake: held('KeyS', 'ArrowDown'),
    steer: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
    urge: held('Space', 'ShiftLeft', 'ShiftRight') === 1,
    reset,
  };
}
