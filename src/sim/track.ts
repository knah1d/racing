// Pure track geometry: no rendering imports, so the game server can share it.
// World axes match Three.js: y is up, the track lies on the x/z plane.

import type { Treat } from './fair.ts';
import type { Patch } from './mud.ts';

export interface TrackSample {
  x: number;
  z: number;
  /** Unit direction of travel. */
  tx: number;
  tz: number;
  /** Signed curvature in 1/m. Positive bends left, negative bends right. */
  curvature: number;
}

export interface Track {
  /** Which of the ROADS it is. */
  road: number;
  samples: TrackSample[];
  /** Distance between neighbouring samples, in metres. */
  spacing: number;
  length: number;
  /** Centre line to the edge of the road. */
  halfWidth: number;
  /** Centre line to the fence. */
  wallDistance: number;
  /** Left out when the road is dry. */
  mud?: readonly Patch[];
  /** Where friends stand at the start, from left to right: metres behind whoever is furthest forward, and metres right of the middle. Left out in every other race. */
  row?: readonly { back: number; side: number }[];
  /** The wide ground that many of them need. */
  field?: Field;
  /** Crosses a river bank, with all that river.ts says about sand, water and wind. */
  bank?: boolean;
  /** Runs through the fair, where fair.ts has these held out for the oxen. */
  treats?: readonly Treat[];
}

/** Ground beside the road on which many carts can stand side by side. */
export interface Field {
  /** How many metres more there are to the left and to the right, and how many of them are firm in sand. */
  more: readonly [left: number, right: number];
  firm: readonly [left: number, right: number];
  /** It is that wide up to so many metres past the line, and over the next `taper` metres it narrows into the road. */
  hold: number;
  taper: number;
  /** The firm part may take longer to do so. */
  firmTaper: number;
}
/** It begins so many metres before the line, and gets as wide within the next few. */
const [BEFORE, OPENS] = [20, 20];

/** How much of the field there is at a place along the lap: 1 at the start line, 0 on the rest of the road. */
export function fieldAt({ field, length }: Track, along: number, taper = field?.taper ?? 0): number {
  if (!field) return 0;
  const past = ((along + length * 1.5) % length) - length / 2;
  const t = Math.max((past - field.hold) / taper, (-BEFORE - past) / OPENS, 0);
  return t >= 1 ? 0 : 1 - t * t * (3 - 2 * t);
}

const moreAt = (track: Track, side: number) => track.field?.more[side < 0 ? 0 : 1] ?? 0;
/** From the middle to the fence, on the left (below 0) or the right. */
export const fenceAt = (track: Track, along: number, side: number) => track.wallDistance + moreAt(track, side) * fieldAt(track, along);
/** From the middle to the edge of the road. Where friends line up, the ground is trodden almost up to the fence. */
export const halfAt = (track: Track, along: number, side: number) =>
  track.halfWidth + (moreAt(track, side) + track.wallDistance - track.halfWidth - 1) * fieldAt(track, along);

export interface TrackPosition {
  /** Closest point on the centre line. */
  x: number;
  z: number;
  tx: number;
  tz: number;
  /** Distance travelled along the lap, 0..length. */
  along: number;
  /** Distance from the centre line. */
  distance: number;
}

type Point = readonly [x: number, z: number];

const VILLAGE: Point[] = [
  [0, -80], [0, 20], [0, 120], [35, 200], [110, 225], [165, 170], [150, 95],
  [190, 35], [265, 40], [315, -20], [290, -100], [215, -130], [160, -190],
  [80, -215], [15, -165],
];
const RIVER: Point[] = [
  [0, -20], [0, 70], [8, 165], [42, 245], [105, 275], [165, 240], [180, 165],
  [158, 85], [172, 0], [190, -85], [158, -155], [95, -175], [38, -150], [6, -90],
];
const FAIR: Point[] = [
  [0, -10], [1.5, 31], [10, 64], [36, 72], [52, 50], [46, 22], [62.5, 3], [90, 14], [98, 44],
  [116, 62], [139.5, 49.5], [140, 14], [123, -16], [92, -24], [72, -46], [40, -52], [12, -38],
];
/** Where on the FAIR food is held out, and from which side. */
const TREATS: readonly Treat[] = [
  { along: 62, side: 1 }, { along: 134, side: -1 }, { along: 207, side: 1 }, { along: 283, side: -1 },
  { along: 355, side: 1 }, { along: 420, side: -1 }, { along: 486, side: 1 },
];

function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
}

function buildTrack(road: number, control: Point[], scale: number, halfWidth: number, wallDistance: number, targetSpacing: number): Track {
  const at = (i: number) => control[(i + control.length) % control.length];
  const dense: Point[] = [];
  const STEPS = 200;
  for (let i = 0; i < control.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < STEPS; s++) {
      const t = s / STEPS;
      dense.push([
        catmullRom(a[0], b[0], c[0], d[0], t) * scale,
        catmullRom(a[1], b[1], c[1], d[1], t) * scale,
      ]);
    }
  }

  // Resample evenly by arc length.
  const cumulative = [0];
  for (let i = 0; i < dense.length; i++) {
    const [p, q] = [dense[i], dense[(i + 1) % dense.length]];
    cumulative.push(cumulative[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const length = cumulative[dense.length];
  const count = Math.round(length / targetSpacing);
  const spacing = length / count;
  const points: Point[] = [];
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const s = i * spacing;
    while (cumulative[seg + 1] < s) seg++;
    const t = (s - cumulative[seg]) / (cumulative[seg + 1] - cumulative[seg]);
    const [p, q] = [dense[seg], dense[(seg + 1) % dense.length]];
    points.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  }

  const samples = points.map(([x, z], i): TrackSample => {
    const prev = points[(i - 1 + count) % count];
    const next = points[(i + 1) % count];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz);
    const turn = wrapAngle(Math.atan2(next[0] - x, next[1] - z) - Math.atan2(x - prev[0], z - prev[1]));
    return { x, z, tx: dx / len, tz: dz / len, curvature: turn / spacing };
  });
  return { road, samples, spacing, length, halfWidth, wallDistance };
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** The places that were looked up last: in a race everybody asks where everybody is, many times in a tick. */
const asked: { samples: TrackSample[]; x: number; z: number; at: TrackPosition }[] = [];
const ASKED = 32;
let oldest = 0;

/** Finds the nearest place on the road. Nobody may change what it returns. */
export function locate(track: Track, x: number, z: number): TrackPosition {
  const { samples } = track;
  for (const known of asked) if (known.x === x && known.z === z && known.samples === samples) return known.at;
  const at = nearest(track, x, z);
  asked[oldest] = { samples, x, z, at };
  oldest = (oldest + 1) % ASKED;
  return at;
}

function nearest(track: Track, x: number, z: number): TrackPosition {
  const { samples, spacing } = track;
  const n = samples.length;
  let best = Infinity;
  let index = 0;
  let along = 0;
  const away = (p: { x: number; z: number }) => Math.sqrt((p.x - x) ** 2 + (p.z - z) ** 2);
  // A rough look first: the road is at most this far away.
  let near = Infinity;
  for (let i = 0; i < n; i += 12) near = Math.min(near, away(samples[i]));
  for (let i = 0; i < n; i++) {
    const p = samples[i];
    // Samples are `spacing` apart, so when this one is far off the next few cannot be nearest.
    const skip = Math.floor((away(p) - near) / (spacing * 1.01));
    if (skip > 0) {
      i += skip - 1;
      continue;
    }
    const q = samples[(i + 1) % n];
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const t = Math.min(1, Math.max(0, ((x - p.x) * ex + (z - p.z) * ez) / (ex * ex + ez * ez)));
    const d = (p.x + ex * t - x) ** 2 + (p.z + ez * t - z) ** 2;
    if (d < best) {
      best = d;
      index = i;
      along = t;
    }
  }
  const p = samples[index];
  const q = samples[(index + 1) % n];
  const tx = p.tx + (q.tx - p.tx) * along;
  const tz = p.tz + (q.tz - p.tz) * along;
  const len = Math.hypot(tx, tz);
  return {
    x: p.x + (q.x - p.x) * along,
    z: p.z + (q.z - p.z) * along,
    tx: tx / len,
    tz: tz / len,
    along: ((index + along) * spacing) % track.length,
    distance: Math.sqrt(best),
  };
}

/** The village road. */
export const track = buildTrack(0, VILLAGE, 0.56, 4.5, 8.5, 1.5);

/** The roads to choose from. */
export const ROADS: readonly { name: string; trait: string; track: Track }[] = [
  { name: 'গ্রামের রাস্তা', trait: 'বাঁক বেশি, কখনো কাদা', track },
  { name: 'নদীর চর', trait: 'নরম বালি, সাঁকো, হাওয়া', track: { ...buildTrack(1, RIVER, 0.92, 7, 13, 1.5), bank: true } },
  { name: 'মেলার রাত', trait: 'সরু রাস্তা, কড়া বাঁক, ঘাস', track: { ...buildTrack(2, FAIR, 1, 3.5, 5.5, 1.5), treats: TREATS } },
];
