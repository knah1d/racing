import type { WebGLRenderer } from 'three';

const SHARPNESS = [1.5, 1.25, 1, 0.8];
const GOOD_FPS = 50;

/** Lowers the picture's sharpness, then drops shadows, on phones that cannot keep up. */
export function createQuality(renderer: WebGLRenderer, setShadows: (on: boolean) => void) {
  const sharpness = SHARPNESS.map((s) => Math.min(devicePixelRatio, s)).filter((s, i, all) => s !== all[i - 1]);
  const knobs = [
    { last: sharpness.length - 1, at: 0, apply: (at: number) => renderer.setPixelRatio(sharpness[at]) },
    { last: 1, at: 0, apply: (at: number) => setShadows(!at) },
  ];
  /** The knob being turned. Past the end, everything has been tried. */
  let turning = 0;
  let before = 0;
  let frames = 0;
  let elapsed = 0;
  let fps = 0;
  knobs[0].apply(0);

  return {
    /** Call once per frame while driving. */
    frame(dt: number) {
      // A pause or a page switch says nothing about speed.
      if (dt >= 0.1) {
        frames = elapsed = 0;
        return;
      }
      frames++;
      elapsed += dt;
      if (elapsed < 2) return;
      fps = frames / elapsed;
      frames = elapsed = 0;
      const knob = knobs[turning];
      if (!knob) return;
      if (before && fps < before * 1.1) {
        // That did not help (a battery saver often caps at 30), so undo it and try the next thing.
        knob.apply(--knob.at);
        turning++;
        before = 0;
      } else if (fps >= GOOD_FPS) {
        before = 0;
      } else if (knob.at < knob.last) {
        before = fps;
        knob.apply(++knob.at);
      } else {
        turning++;
        before = 0;
      }
    },
    summary: () => (fps ? `${Math.round(fps)} fps at ${sharpness[knobs[0].at]}× sharpness${knobs[1].at ? ', no shadows' : ''}` : ''),
  };
}
