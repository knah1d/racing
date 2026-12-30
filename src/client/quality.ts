import type { WebGLRenderer } from 'three';

const SHARPNESS = [1.5, 1.25, 1, 0.8];
const GOOD_FPS = 50;

/** Lowers the picture's sharpness on phones that cannot keep up. */
export function createQuality(renderer: WebGLRenderer) {
  const levels = SHARPNESS.map((s) => Math.min(devicePixelRatio, s)).filter((s, i, all) => s !== all[i - 1]);
  let level = 0;
  let settled = levels.length < 2;
  let before = 0;
  let frames = 0;
  let elapsed = 0;
  let fps = 0;
  renderer.setPixelRatio(levels[0]);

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
      if (settled) return;
      if (before && fps < before * 1.1) {
        // The last step did not help (a battery saver often caps at 30), so undo it.
        level--;
        settled = true;
      } else if (fps < GOOD_FPS && level < levels.length - 1) {
        before = fps;
        level++;
      } else {
        before = 0;
        return;
      }
      renderer.setPixelRatio(levels[level]);
    },
    summary: () => (fps ? `${Math.round(fps)} fps at ${levels[level]}× sharpness` : ''),
  };
}
