// Mud after rain. A race's patches all follow from one number, its seed, so the phones and
// the server agree on them. Seed 0 is a dry road.
import type { Track } from './track.ts';

export interface Patch {
  /** Middle of the patch: metres along the lap, and metres right of the middle of the road. */
  along: number;
  side: number;
  /** Half its length and half its width. */
  length: number;
  width: number;
}

/** Share of races run after rain. */
const RAINY = 1 / 3;
/** The start stays dry this far on both sides of the line. */
const DRY_START = 45;
const EVERY = 82;
/** The dry strip left beside each patch, at its narrowest and widest. */
const LANE = [2.6, 3.4] as const;

/** Picks the weather for a race. */
export const pickWeather = (random: () => number): number => (random() < RAINY ? 1 + Math.floor(random() * 1e6) : 0);

/** The river bank drinks up all rain, and nobody holds a fair in it. */
export const staysDry = ({ bank, treats }: Track) => !!bank || !!treats;

/** The same road with this seed's mud on it. */
export function withMud(track: Track, seed: number): Track {
  if (!seed) return track.mud ? { ...track, mud: undefined } : track;
  let s = seed;
  const between = (from: number, to: number) => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return from + ((s >>> 8) / 2 ** 24) * (to - from);
  };
  between(0, 1);
  const room = track.length - DRY_START * 2;
  const count = Math.floor(room / EVERY);
  const edge = track.halfWidth + 0.4;
  let right = between(0, 1) < 0.5;
  const mud = Array.from({ length: count }, (_, i): Patch => {
    const length = between(7, 13);
    const width = (track.halfWidth + edge - between(...LANE)) / 2;
    // Mostly on the other side than the last one, so there is some weaving to do.
    if (between(0, 1) < 0.7) right = !right;
    const slack = room / count / 2 - length;
    const along = DRY_START + ((i + 0.5) * room) / count + between(-slack, slack) * 0.8;
    return { along, side: (edge - width) * (right ? 1 : -1), length, width };
  });
  return { ...track, mud };
}

/** How deep the mud is, from 0 (dry) to 1. */
export function mudAt(mud: readonly Patch[] | undefined, along: number, side: number): number {
  let depth = 0;
  for (const patch of mud ?? []) {
    const u = (along - patch.along) / patch.length;
    if (Math.abs(u) >= 1) continue;
    const v = (side - patch.side) / patch.width;
    depth = Math.max(depth, Math.min(1, (1 - u * u - v ** 4) * 2.5));
  }
  return depth;
}

/** Where on the road to drive to stay dry, for somebody who would rather be at `side`. */
export function dryLine(mud: readonly Patch[] | undefined, along: number, side: number, halfWidth: number): number {
  for (const patch of mud ?? []) {
    const ahead = patch.along - along;
    if (ahead < -patch.length - 3 || ahead > patch.length + 26) continue;
    const bank = patch.side > 0 ? patch.side - patch.width : patch.side + patch.width;
    const lane = (bank - Math.sign(patch.side) * halfWidth) / 2;
    return patch.side > 0 ? Math.min(side, lane) : Math.max(side, lane);
  }
  return side;
}
