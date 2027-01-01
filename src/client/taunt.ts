// The last word after a race against the computer: whoever has won looks down at the player and has something to say, and whoever is paid back does not
// know what to say any more. He is seen close up in the half of the picture that the results leave free, before the camera goes back to the player's own cart.
import * as THREE from 'three';
import type { CartState } from '../sim/cart.ts';
import { reading } from './announcer.ts';
import { STAND } from './cartModel.ts';
import type { Act } from './driver.ts';
import type { createVoices } from './voices.ts';

/** Seconds until he speaks: a winner has to enjoy it first. And until the picture goes, once he has spoken. */
const BEFORE = { won: 1.05, passed: 0.45 };
const AFTER = 0.55;
/** From the planks to his eyes, in metres; he stands a little bent. */
const EYES = 1.53;

const { smoothstep: over, clamp } = THREE.MathUtils;
/** Up from 0 to 1 and down again. */
const pulse = (time: number, from: number, to: number) => Math.sin(Math.PI * clamp((time - from) / (to - from), 0, 1));

export function createTaunt(voices: ReturnType<typeof createVoices>) {
  let time = Infinity;
  let lasts = 0;
  let [who, name] = ['', ''];
  let event: keyof typeof BEFORE = 'won';
  let words: ReturnType<typeof voices.retort>;
  let speaks = 0;
  let after = () => {};
  const aim = new THREE.Vector3();
  const isOn = () => time >= 0 && time < lasts;
  const end = () => {
    // Nobody finishes a sentence from a picture that is gone.
    if (time < lasts) voices.cut();
    time = Infinity;
    document.documentElement.classList.remove('taunting');
  };

  return {
    isOn,
    end,
    /** The picture is about to go to him. */
    waits: () => time < 0,
    /** Whose face it is. */
    who: () => (isOn() ? who : ''),
    /** `called` is his name, `slot` that of his cart, and in `wait` seconds the picture goes to him; `line` is what he talks about. `then` is called when it goes back, unless something else has ended it. Returns how long all of it takes, in seconds. */
    begin(id: string, called: string, slot: number, how: keyof typeof BEFORE, wait: number, then: () => void, line: Parameters<typeof voices.retort>[1] = how): number {
      [time, who, name, event, after] = [-wait, id, called, how, then];
      words = voices.retort(slot, line);
      speaks = words[2] || reading(words[0]);
      lasts = BEFORE[how] + speaks + AFTER;
      // All the others are silent until the camera is back.
      voices.wait(wait + lasts);
      document.documentElement.classList.add('taunting');
      return wait + lasts;
    },
    /** Call every frame before the carts are drawn. */
    update(dt: number) {
      if (time >= lasts) return;
      const was = time;
      time += dt;
      if (was < BEFORE[event] && time >= BEFORE[event]) voices.sneer(who, name, words, speaks);
      if (time < lasts) return;
      end();
      after();
    },
    /** 1 while he still has his arms up. */
    joy: () => Number(event === 'won' && time < BEFORE.won - 0.4),
    act(): Act {
      const since = time - BEFORE[event];
      const talks = since > 0 && since < speaks;
      const mouth = talks ? 0.75 * Math.max(0, Math.sin(since * 17) * 0.55 + Math.sin(since * 29) * 0.45) : 0;
      const smug = over(since, -0.45, -0.1);
      const blink = Math.max(pulse(time, 0.5, 0.63), pulse(since, speaks * 0.6, speaks * 0.6 + 0.13));
      const face: Partial<Act> = event === 'won'
        ? { look: 0.3 * over(since, -0.5, -0.15), nod: 0.1 * smug - 0.05 * Math.sin(since * 5) * Number(talks), brow: smug, lids: Math.max(blink, 0.3 * smug), smirk: smug * (talks ? 0.6 : 1), mouth }
        : { look: 0.34 - 0.16 * Math.sin(time * 5) * over(since, 0.2, 0.6), nod: 0.05, brow: -0.9, lids: blink, smirk: -1, mouth: Math.max(mouth, 0.45 * (1 - over(time, 0.3, 0.45))) };
      return { at: [0, 0, 0], facing: 0, gait: 'stand', since: 0, free: 0, tuck: 0, crouch: 0, lean: 0, twist: 0, look: 0, nod: 0, brow: 0, lids: 0, smirk: 0, mouth: 0, eyes: 0, carry: 0, aloft: 0, lips: 0, fling: 0, biri: 'mouth', riding: 1, ...face };
    },
    /** Puts the camera in front of him, over the backs of his oxen. `height` is that of the ground under him. */
    film(camera: THREE.PerspectiveCamera, { x, z, cartHeading }: CartState, height: number) {
      const wide = camera.aspect > 1;
      const [sin, cos] = [Math.sin(cartHeading), Math.cos(cartHeading)];
      // He goes where the signs leave room: to the left of the picture, or to the upper half of an upright one.
      const [aside, low, far] = wide ? [0.82, 0.16, 2.45 - 0.05 * time] : [0, 0.46, 2.5 - 0.05 * time];
      const at = (side: number, up: number, ahead: number, into: THREE.Vector3) => into.set(x + sin * (STAND[2] + ahead) + cos * side, height + STAND[1] + up, z + cos * (STAND[2] + ahead) - sin * side);
      at(aside + (wide ? 0 : 0.5), EYES + 0.1, far, camera.position);
      camera.lookAt(at(aside, EYES - low, 0, aim));
      camera.fov = wide ? 36 : 52;
      camera.updateProjectionMatrix();
      // His words are hung up before the picture is drawn.
      camera.updateMatrixWorld();
    },
  };
}
