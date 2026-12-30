import { NO_INPUT, type CartInput } from '../sim/cart.ts';

/** How far a thumb travels for full steering, in CSS pixels. */
const FULL_STEER = 58;
const DEAD_ZONE = 5;

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight',
]);

const down = new Set<string>();
const thumbs = { steer: 0, gallop: false, stop: false };
let resetPressed = false;
let active = false;
let touch = matchMedia('(pointer: coarse)').matches;

const el = (id: string) => document.getElementById(id)!;

export const usingTouch = () => touch;

function setTouch(on: boolean): void {
  touch = on;
  document.documentElement.classList.toggle('touch', on);
}

/** While inactive (a menu is open) the oxen are left to stop on their own. */
export function setActive(on: boolean): void {
  if (on === active) return;
  active = on;
  releaseAll();
}

export function pressReset(): void {
  resetPressed = true;
}

let letGoOfSteering = () => {};

function releaseAll(): void {
  down.clear();
  thumbs.gallop = thumbs.stop = false;
  letGoOfSteering();
}

export function listenForInput(): void {
  setTouch(touch);
  // Follow whichever the player used last; some laptops have both.
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && !touch) setTouch(true);
  }, true);

  addEventListener('keydown', (e) => {
    if (!active || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyR' && !e.repeat) resetPressed = true;
    if (!GAME_KEYS.has(e.code)) return;
    if (touch) setTouch(false);
    down.add(e.code);
    e.preventDefault();
  });
  addEventListener('keyup', (e) => down.delete(e.code));
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);
  // A long press must not open a menu, and iPhones must not pinch-zoom the page.
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('gesturestart', (e) => e.preventDefault());

  holdButton(el('gallop'), (on) => (thumbs.gallop = on));
  holdButton(el('stop'), (on) => (thumbs.stop = on));
  listenForSteering();
}

function holdButton(button: HTMLElement, set: (on: boolean) => void): void {
  const change = (on: boolean) => {
    set(on);
    if (on && touch) navigator.vibrate?.(12);
  };
  button.addEventListener('pointerdown', (e) => {
    // Keep the press even if the thumb slides off the button.
    button.setPointerCapture(e.pointerId);
    change(true);
    e.preventDefault();
  });
  button.addEventListener('lostpointercapture', () => change(false));
}

/** Steering starts wherever the left thumb lands, so there is nothing to aim for. */
function listenForSteering(): void {
  const [zone, base, knob] = ['steer', 'steer-base', 'steer-knob'].map(el);
  let finger: number | null = null;
  let origin = 0;

  const show = (offset: number) => (knob.style.transform = `translateX(${offset}px)`);
  letGoOfSteering = () => {
    finger = null;
    thumbs.steer = 0;
    base.classList.remove('held');
    base.style.translate = '';
    show(0);
  };

  zone.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || finger !== null) return;
    finger = e.pointerId;
    origin = e.clientX;
    zone.setPointerCapture(e.pointerId);
    const rest = base.getBoundingClientRect();
    base.style.translate = `${e.clientX - rest.left - rest.width / 2}px ${e.clientY - rest.top - rest.height / 2}px`;
    base.classList.add('held');
    e.preventDefault();
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return;
    const offset = Math.min(FULL_STEER, Math.max(-FULL_STEER, e.clientX - origin));
    // Past full steering the centre follows the thumb, so turning back is instant.
    origin = e.clientX - offset;
    show(offset);
    const amount = Math.max(0, Math.abs(offset) - DEAD_ZONE) / (FULL_STEER - DEAD_ZONE);
    // Gentle near the middle, for small corrections.
    thumbs.steer = Math.sign(offset) * amount ** 1.3;
  });
  zone.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === finger) letGoOfSteering();
  });
}

const held = (...codes: string[]) => (codes.some((c) => down.has(c)) ? 1 : 0);

/** Call once per tick: a reset counts for one tick only. */
export function readInput(): CartInput {
  const reset = resetPressed;
  resetPressed = false;
  if (!active) return { ...NO_INPUT, reset };
  return {
    // With thumbs, the oxen trot on their own.
    throttle: touch ? 1 : held('KeyW', 'ArrowUp'),
    brake: thumbs.stop ? 1 : held('KeyS', 'ArrowDown'),
    steer: thumbs.steer || held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
    urge: thumbs.gallop || held('Space', 'ShiftLeft', 'ShiftRight') === 1,
    reset,
  };
}
