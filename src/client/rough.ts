// How uneven the ground is: ruts, hollows and lumps, a few centimetres high. Wheels feel it, and the light on the road shows it.
// It never decides a race, so it has no place among the rules.
import * as THREE from 'three';
import { axlePosition, type CartState } from '../sim/cart.ts';
import { groundAt } from '../sim/river.ts';
import { fenceAt, halfAt, locate, type Track } from '../sim/track.ts';

/** The pattern reaches this far to either side of the road, in metres, and starts again after about so many. */
const WIDE = 8;
const LONG = 118;
const [COLUMNS, ROWS] = [128, 1024];
/** Where wheels have worn their ruts, in metres right of the middle, and how high the road stands between them. */
const RUTS = [-2.75, -0.95, 0.95, 2.75];
const CROWN = 0.08;
/** Half the way between two wheels, and between two oxen. */
const HALF = 0.95;
const BESIDE = 0.62;

/** A soft hill between -1 and 1. */
const hill = (x: number) => (Math.abs(x) < 1 ? (1 - x * x) ** 2 : 0);

/** The middle of every rut, `share` of the way through the pattern. They wander a little from side to side. */
function rutsAt(share: number): number[] {
  const lap = share * Math.PI * 2;
  const wander = 0.12 * Math.sin(lap * 9) + 0.09 * Math.sin(lap * 14 + 2);
  return RUTS.map((rut) => rut - Math.sign(rut) * wander);
}

export interface Rough {
  /** The height at a place on the road, in metres. */
  at(along: number, side: number): number;
  /** Where to put the points of a road that is `reach` metres wide to either side, so that its ruts can be seen. */
  points(along: number, reach: number): number[];
  /** How many metres the pattern takes, a whole number of times in a lap. */
  tile: number;
  /** Slopes to the right and ahead, and the height, for the light on the road. */
  picture(): THREE.DataTexture;
}

/** The height at a place, also on the wide ground at a start of friends: that is trodden flat. */
export function heightOn(rough: Rough, track: Track, along: number, side: number): number {
  const { smoothstep } = THREE.MathUtils;
  const flat = smoothstep(Math.abs(side), track.halfWidth - 0.3, track.halfWidth + 0.5) * smoothstep(halfAt(track, along, side) - track.halfWidth, 0.2, 1.5);
  return rough.at(along, side) * (1 - flat) + CROWN * flat;
}

const worn: Rough[] = [];
/** The ground of a road, which stays the same however many start there. */
export const roughOf = (track: Track, random: () => number): Rough => (worn[track.road] ??= createRough(track, random));

/** Wears the ground out. `random` gives every road its own hollows. */
export function createRough(track: Track, random: () => number): Rough {
  const tile = track.length / Math.round(track.length / LONG);
  const [stepX, stepY] = [(WIDE * 2) / COLUMNS, tile / ROWS];
  /** Lumps about `size` metres across, from -0.5 to 0.5, one row at a time. They fit together where the pattern starts again. */
  const lumps = (size: number) => {
    const [w, h] = [Math.ceil((WIDE * 2) / size) + 1, Math.max(2, Math.round(tile / size))];
    const dots = Float32Array.from({ length: w * h }, () => random() - 0.5);
    const soft = (t: number) => t * t * (3 - 2 * t);
    const [line, now] = [new Float32Array(COLUMNS), new Float32Array(w)];
    return (row: number) => {
      const v = (row / ROWS) * h;
      const k = Math.floor(v);
      const b = soft(v - k);
      for (let i = 0; i < w; i++) now[i] = dots[k * w + i] * (1 - b) + dots[((k + 1) % h) * w + i] * b;
      for (let column = 0; column < COLUMNS; column++) {
        const u = (column * stepX) / size;
        const i = Math.min(w - 2, Math.floor(u));
        line[column] = now[i] + (now[i + 1] - now[i]) * soft(u - i);
      }
      return line;
    };
  };
  const kinds = [lumps(1.9), lumps(0.6), lumps(1.1), lumps(15)];
  const hollows = Array.from({ length: 17 }, (_, i) => ({
    y: ((i + random() * 0.8) / 17) * tile, x: (random() - 0.5) * 2 * (track.halfWidth - 0.6),
    long: 0.5 + random() * 0.5, wide: 0.35 + random() * 0.3, deep: 0.04 + random() * 0.045,
  }));
  const heights = new Float32Array(COLUMNS * ROWS);
  for (let row = 0; row < ROWS; row++) {
    const y = row * stepY;
    const lap = (y / tile) * Math.PI * 2;
    const worn = track.bank ? [] : rutsAt(y / tile);
    const [broad, fine, clods, stretch] = kinds.map((next) => next(row));
    // Hooves and wheels work the ground up into little waves.
    const wave = 0.026 * Math.sin(Math.round(tile / 0.95) * lap);
    for (let column = 0; column < COLUMNS; column++) {
      const x = column * stepX - WIDE;
      const wild = THREE.MathUtils.smoothstep(Math.abs(x), track.halfWidth - 0.3, track.halfWidth + 0.9);
      let ruts = 0;
      for (const rut of worn) {
        const off = Math.abs(x - rut);
        ruts += 0.014 * hill((off - 0.44) / 0.2) - 0.05 * hill(off / 0.27);
      }
      const road = CROWN + ruts + broad[column] * 0.055 + fine[column] * 0.026 + Math.max(0, stretch[column]) * wave;
      heights[row * COLUMNS + column] = road * (1 - wild) + (clods[column] * 0.08 + fine[column] * 0.03) * wild;
    }
  }
  for (const { x, y, long, wide, deep } of track.bank ? [] : hollows) {
    for (let row = Math.floor((y - long * 1.6) / stepY); row <= (y + long * 1.6) / stepY; row++) {
      for (let column = Math.max(0, Math.floor((x - wide * 1.6 + WIDE) / stepX)); column <= Math.min(COLUMNS - 1, (x + wide * 1.6 + WIDE) / stepX); column++) {
        const away = Math.hypot((row * stepY - y) / long, (column * stepX - WIDE - x) / wide);
        heights[((row + ROWS) % ROWS) * COLUMNS + column] += 0.2 * deep * hill((away - 1.15) / 0.45) - deep * hill(away);
      }
    }
  }
  const dot = (row: number, column: number) => heights[(((row % ROWS) + ROWS) % ROWS) * COLUMNS + Math.min(COLUMNS - 1, Math.max(0, column))];

  let texture: THREE.DataTexture | undefined;
  return {
    tile,
    points(along, reach) {
      const beside = [-0.5, -0.27, -0.13, 0, 0.13, 0.27, 0.5];
      const places = [-reach, -track.halfWidth - 0.4, -3.6, -1.85, 0, 1.85, 3.6, track.halfWidth + 0.4, reach];
      return [...places, ...rutsAt((along / tile) % 1).flatMap((rut) => beside.map((off) => rut + off))].sort((a, b) => a - b);
    },
    at(along, side) {
      const [u, v] = [(side + WIDE) / stepX, along / stepY];
      const [i, k] = [Math.floor(u), Math.floor(v)];
      const [a, b] = [u - i, v - k];
      return (dot(k, i) * (1 - a) + dot(k, i + 1) * a) * (1 - b) + (dot(k + 1, i) * (1 - a) + dot(k + 1, i + 1) * a) * b;
    },
    picture() {
      if (texture) return texture;
      const data = new Uint8Array(COLUMNS * ROWS * 4);
      const byte = (n: number) => Math.min(255, Math.max(0, Math.round(128 + n * 127)));
      for (let row = 0; row < ROWS; row++) {
        for (let column = 0; column < COLUMNS; column++) {
          const right = (dot(row, column + 1) - dot(row, column - 1)) / (2 * stepX);
          const ahead = (dot(row + 1, column) - dot(row - 1, column)) / (2 * stepY);
          data.set([byte(right / SLOPE), byte(ahead / SLOPE), byte((dot(row, column) - CROWN) / HEIGHT), 255], (row * COLUMNS + column) * 4);
        }
      }
      texture = new THREE.DataTexture(data, COLUMNS, ROWS);
      texture.wrapT = THREE.RepeatWrapping;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = 4;
      texture.needsUpdate = true;
      return texture;
    },
  };
}
/** The steepest slope, and the furthest from the height of the road in metres, that the picture can hold. */
export const SLOPE = 0.5;
export const HEIGHT = 0.1;
/** The share of the pattern's width at which a place `side` metres right of the middle is found, as a line of shader code. */
export const acrossPattern = (side: string) => `(${side} / ${(WIDE * 2).toFixed(1)} + 0.5)`;

/** The unevenness under a cart, in metres: under its left and right wheel, and under its left and right ox. */
export interface Underfoot {
  wheels: readonly [left: number, right: number];
  oxen: readonly [left: number, right: number];
  /** Metres left to the fence, for whichever is nearer to it: the oxen or the axle. */
  fence: number;
}

export function underfoot(rough: Rough, track: Track, cart: CartState): Underfoot {
  let fence = Infinity;
  const pair = (x: number, z: number, heading: number, apart: number): [number, number] => {
    const at = locate(track, x, z);
    const [out, far] = [(z - at.z) * at.tx - (x - at.x) * at.tz, at.distance];
    fence = Math.min(fence, fenceAt(track, at.along, out) - far);
    const under = (px: number, pz: number) => {
      const [dx, dz] = [px - at.x, pz - at.z];
      const [along, side] = [at.along + dx * at.tx + dz * at.tz, dz * at.tx - dx * at.tz];
      const height = heightOn(rough, track, along, side);
      switch (groundAt(track, along, side)) {
        // Every plank gives the wheel a knock.
        case 'planks': return 0.03 + 0.013 * ((((along / 0.31) % 1) + 1) % 1);
        case 'water': return height * 2 - 0.15;
        // Wheels never stand on top of sand.
        case 'sand': return (height - CROWN) * (0.7 + cart.mud * 2.4) - 0.02;
        default: return height * (1 + cart.mud * 0.6);
      }
    };
    const [cos, sin] = [Math.cos(heading) * apart, Math.sin(heading) * apart];
    return [under(x + cos, z - sin), under(x - cos, z + sin)];
  };
  const axle = axlePosition(cart);
  return { wheels: pair(axle.x, axle.z, cart.cartHeading, HALF), oxen: pair(cart.x, cart.z, cart.heading, BESIDE), fence };
}
