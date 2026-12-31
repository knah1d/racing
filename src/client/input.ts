import { NO_INPUT, type CartInput } from '../sim/cart.ts';

/** How far a thumb travels for full steering, in CSS pixels. */
const FULL_STEER = 58;
const DEAD_ZONE = 5;

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight',
]);

const down = new Set<string>();
const thumbs = { steer: 0, gallop: false, stop: false, left: false, right: false };
/** Ticks an arrow or a steering key has been held. */
let arrowTicks = 0;
let resetPressed = false;
let active = false;
let touch = matchMedia('(pointer: coarse)').matches;

export const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Kept under a new name since the reins got a voice, so that everybody meets them once.
let arrows = localStorage.getItem('steer with') === 'arrows';
export const usingArrows = () => arrows;

/** Thumbs steer with the reins, or with two arrows. */
export function setArrows(on: boolean): void {
  arrows = on;
  localStorage.setItem('steer with', on ? 'arrows' : 'reins');
  document.documentElement.classList.toggle('reins', !on);
}

export const usingTouch = () => touch;

let auto = localStorage.getItem('driving') !== 'manual';
/** Whether the oxen trot on their own: always for thumbs, and with keys unless the player would rather hold one down. */
export const usingAuto = () => touch || auto;

export function setAuto(on: boolean): void {
  auto = on;
  localStorage.setItem('driving', on ? 'auto' : 'manual');
  document.documentElement.classList.toggle('auto', on);
}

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
  thumbs.gallop = thumbs.stop = thumbs.left = thumbs.right = false;
  letGoOfSteering();
}

export function listenForInput(): void {
  setTouch(touch);
  setArrows(arrows);
  setAuto(auto);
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
  holdButton(el('left'), (on) => (thumbs.left = on));
  holdButton(el('right'), (on) => (thumbs.right = on));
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
  const [zone, reins, grip] = ['steer', 'reins', 'grip'].map((id) => el(id));
  const ropes = [...el('ropes').children];
  let finger: number | null = null;
  let origin = 0;

  const show = (offset: number) => {
    grip.setAttribute('transform', `translate(${110 + offset} 148) rotate(${offset * 0.25})`);
    // Pulling one way tightens that rein and lets the other hang.
    ropes.forEach((rope, i) => {
      const side = i < 2 ? -1 : 1;
      const [x, end] = [110 + side * 76, 110 + offset + side * 30];
      const slack = Math.max(0, -side * offset) * 0.9 + 3;
      rope.setAttribute('d', `M${x} 24Q${(x + end) / 2 + side * slack * 0.5} ${86 + slack} ${end} ${148 + side * offset * 0.12}`);
    });
  };
  show(0);
  letGoOfSteering = () => {
    finger = null;
    thumbs.steer = 0;
    reins.classList.remove('held');
    reins.style.translate = '';
    show(0);
  };

  zone.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || finger !== null) return;
    finger = e.pointerId;
    origin = e.clientX;
    zone.setPointerCapture(e.pointerId);
    // The grip comes to the thumb.
    const rest = grip.getBoundingClientRect();
    reins.style.translate = `${e.clientX - rest.left - rest.width / 2}px ${e.clientY - rest.top - rest.height / 2}px`;
    reins.classList.add('held');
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

/** Arrows start gently, for small corrections, and pull harder the longer they are held. */
function arrowSteer(way: number): number {
  arrowTicks = way ? arrowTicks + 1 : 0;
  return way * Math.min(1, 0.4 + arrowTicks / 40);
}

/** Call once per tick: a reset counts for one tick only. */
export function readInput(): CartInput {
  const reset = resetPressed;
  resetPressed = false;
  if (!active) return { ...NO_INPUT, reset };
  const keys = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
  const arrows = Number(thumbs.right) - Number(thumbs.left) || (auto ? keys : 0);
  return {
    throttle: usingAuto() ? 1 : held('KeyW', 'ArrowUp'),
    brake: thumbs.stop ? 1 : held('KeyS', 'ArrowDown'),
    steer: thumbs.steer || arrowSteer(arrows) || keys,
    urge: thumbs.gallop || held('Space', 'ShiftLeft', 'ShiftRight') === 1,
    reset,
  };
}
