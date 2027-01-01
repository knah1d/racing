// One lap that can be raced again later: your own best one, or a friend's, sent as a link.
// Everything needed for the same race is inside, so no server has to remember anything.
import { createCart, KINDS, TEAMS, TICK_RATE, TUNING, WAITING, type CartState } from './cart.ts';
import { progress } from './heat.ts';
import { WAVE } from './rivals.ts';
import { locate, ROADS, wrapAngle, type Track } from './track.ts';

/** What a ghost on each of the ROADS starts with. Take a new number whenever that road or the letters change: old ghosts would drive through the fields. */
const VERSIONS = [5, 6, 7] as const;
/** And with one of these when it is from the time when the player started in the back row. */
const BACK_ROW: readonly number[] = [1, 2, 4];
/** Ticks between two marks of the lap. */
const EVERY = 45;
/** Metres covered between two marks, at the least and at the most. */
const STEP = [-1.5, 11.5] as const;
/** Metres right of the middle of each road. */
const SIDES = [[-9, 9], [-13.5, 13.5], [-6.5, 6.5]] as const;
/** The race a ghost comes from may take this long, in ticks: less is impossible on that road, more is not worth sending. */
const SHORTEST = [60, 60, 35].map((seconds) => seconds * TICK_RATE);
const LONGEST = 5 * 60 * TICK_RATE;
/** The place of the player in the back row. */
const SLOT = 3;
const NAME_BYTES = 90;

/** What makes two races the same. */
export interface Setting {
  /** Which of the ROADS it is on. */
  road: number;
  /** How good the computer's drivers are. */
  level: number;
  /** Decides their form of the day. */
  form: number;
  /** The seed of the mud. */
  mud: number;
}

interface Mark {
  /** Metres driven, as in `progress`. */
  metres: number;
  side: number;
}

export interface Ghost extends Setting {
  name: string;
  kind: number;
  /** The oxen it was driven with. Whoever races against it gets the same. */
  team: number;
  /** When it finished, in ticks after the start signal. */
  time: number;
  marks: readonly Mark[];
}

/** The same random numbers again for the same `form`. */
export function luck(form: number): () => number {
  let s = form;
  const next = () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) >>> 8) / 2 ** 24;
  next();
  return next;
}

/** Notes where a cart is while it races. */
export class Recorder {
  private readonly marks: Mark[] = [];
  private readonly track: Track;

  constructor(track: Track) {
    this.track = track;
  }

  /** Call once per tick, after the carts have moved. */
  note(cart: CartState, clock: number): void {
    if (clock < 0 || clock % EVERY || this.marks.length * EVERY > LONGEST) return;
    const at = locate(this.track, cart.x, cart.z);
    this.marks.push({ metres: progress(this.track, cart), side: (cart.z - at.z) * at.tx - (cart.x - at.x) * at.tz });
  }

  /** The finished lap, or null when it is too slow to keep. */
  ghost(setting: Setting, { kind, team }: CartState, time: number, name = ''): Ghost | null {
    if (time < SHORTEST[setting.road] || time > LONGEST) return null;
    return { ...setting, kind, team, time, name, marks: this.marks.slice(0, Math.ceil(time / EVERY) + 1) };
  }
}

const smooth = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/** Metres driven and the place across the road at any moment. */
function markAt({ marks }: Ghost, clock: number): Mark {
  const at = Math.min(marks.length - 1, Math.max(0, clock / EVERY));
  const i = Math.floor(at);
  const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map((k) => marks[Math.min(marks.length - 1, Math.max(0, k))]);
  return { metres: smooth(a.metres, b.metres, c.metres, d.metres, at - i), side: smooth(a.side, b.side, c.side, d.side, at - i) };
}

function pointAt({ samples, spacing, length }: Track, { metres, side }: Mark) {
  const along = (((metres % length) + length) % length) / spacing;
  const i = Math.floor(along);
  const [p, q, t] = [samples[i % samples.length], samples[(i + 1) % samples.length], along - i];
  const mix = (a: number, b: number) => a + (b - a) * t;
  const [tx, tz] = [mix(p.tx, q.tx), mix(p.tz, q.tz)];
  return { x: mix(p.x, q.x) - tz * side, z: mix(p.z, q.z) + tx * side, road: Math.atan2(tx, tz) };
}

/** The cart as it was at that moment, to be drawn. `clock` may lie between two ticks. */
export function haunt(ghost: Ghost, track: Track, clock: number): CartState {
  const cart = createCart(track, SLOT, ghost.kind);
  const place = (at: number) => pointAt(track, markAt(ghost, at));
  const [here, before, after] = [place(clock), place(clock - 4), place(clock + 4)];
  cart.x = here.x;
  cart.z = here.z;
  const [dx, dz] = [after.x - before.x, after.z - before.z];
  cart.speed = (Math.hypot(dx, dz) / 8) * TICK_RATE;
  // Standing still says nothing about where it faces.
  const sure = Math.min(1, cart.speed / 2);
  cart.heading = wrapAngle(here.road + wrapAngle(Math.atan2(dx, dz) - here.road) * sure);
  // The axle goes where the oxen went.
  const tail = place(clock - (TUNING.poleLength / Math.max(3, cart.speed)) * TICK_RATE);
  const behind = wrapAngle(Math.atan2(cart.x - tail.x, cart.z - tail.z) - here.road);
  cart.cartHeading = wrapAngle(here.road + behind * Math.min(1, Math.hypot(cart.x - tail.x, cart.z - tail.z) / 2) * sure);
  return cart;
}

/** Where ghosts start, in metres driven. */
const startOf = (road: number, backRow: boolean) => (backRow ? progress(ROADS[road].track, createCart(ROADS[road].track, SLOT)) : -WAITING);

/** When the ghost had driven this far, in ticks; its finish if that is further than it went. */
export function timeAt({ marks, time }: Ghost, metres: number): number {
  let i = 0;
  while (i < marks.length - 1 && marks[i + 1].metres <= metres) i++;
  if (i === marks.length - 1) return time;
  const [from, to] = [marks[i].metres, marks[i + 1].metres];
  return Math.min(time, (i + Math.max(0, metres - from) / Math.max(0.01, to - from)) * EVERY);
}

const toByte = (n: number, [from, to]: readonly [number, number]) => Math.min(255, Math.max(0, Math.round(((n - from) / (to - from)) * 255)));
const fromByte = (byte: number, [from, to]: readonly [number, number]) => from + (byte / 255) * (to - from);
/** Notices a link that was cut off or mistyped. */
const checksum = (bytes: Uint8Array) => bytes.reduce((sum, byte) => (sum * 31 + byte) % 65521, 7);
const HEAD = 14;

/** Packs a ghost into letters that every chat app leaves alone in a link. */
export function encodeGhost({ road, level, form, mud, kind, team, time, name, marks }: Ghost): string {
  const letters = new TextEncoder().encode(name);
  const bytes = new Uint8Array(HEAD + letters.length + marks.length * 2 + 2);
  const view = new DataView(bytes.buffer);
  const backRow = marks[0].metres < -WAITING * 2;
  view.setUint8(0, (backRow ? BACK_ROW : VERSIONS)[road]);
  // Links from before there were oxen to win have a 0 in the upper half.
  view.setUint8(1, kind | (team << 4));
  // There is no last level, but those that do not fit in here are the same as some that do.
  view.setUint8(2, level > 255 ? level - Math.ceil((level - 255) / WAVE) * WAVE : level);
  view.setUint16(3, form);
  view.setUint32(5, mud);
  view.setUint16(9, time);
  view.setUint16(11, marks.length);
  view.setUint8(13, letters.length);
  bytes.set(letters, HEAD);
  let at = HEAD + letters.length;
  // Each step starts from where the last one was rounded to, so the errors never add up.
  let metres = startOf(road, backRow);
  marks.forEach((mark, i) => {
    const step = toByte(mark.metres - metres, STEP);
    if (i || !backRow) metres += fromByte(step, STEP);
    bytes[at++] = step;
    bytes[at++] = toByte(mark.side, SIDES[road]);
  });
  view.setUint16(at, checksum(bytes.subarray(0, at)));
  // Chat apps read some signs as the end of a link, or as italics.
  return btoa(String.fromCharCode(...bytes)).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '.') + 'g';
}

/** Reads a ghost back, or gives null for anything else: the letters come from strangers. */
export function decodeGhost(letters: string): Ghost | null {
  if (letters.length > 1600 || !/^[A-Za-z0-9.-]+g$/.test(letters)) return null;
  let bytes: Uint8Array;
  let name: string;
  try {
    bytes = Uint8Array.from(atob(letters.slice(0, -1).replaceAll('-', '+').replaceAll('.', '/')), (c) => c.charCodeAt(0));
    if (bytes.length < HEAD + 2 || bytes[13] > NAME_BYTES) return null;
    name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(HEAD, HEAD + bytes[13]));
  } catch {
    return null;
  }
  const backRow = BACK_ROW.includes(bytes[0]);
  const road = (backRow ? BACK_ROW : VERSIONS).findIndex((version) => version === bytes[0]);
  if (road < 0) return null;
  const { track } = ROADS[road];
  const view = new DataView(bytes.buffer);
  const [kind, team, level, form, mud, time, count] = [bytes[1] & 15, bytes[1] >> 4, bytes[2], view.getUint16(3), view.getUint32(5), view.getUint16(9), view.getUint16(11)];
  const from = HEAD + bytes[13];
  const end = from + count * 2;
  if (bytes.length !== end + 2 || view.getUint16(end) !== checksum(bytes.subarray(0, end))) return null;
  if (!KINDS[kind] || !TEAMS[team] || level < 1 || mud > 1e7) return null;
  if (time < SHORTEST[road] || time > LONGEST || count !== Math.ceil(time / EVERY) + 1) return null;
  let metres = startOf(road, backRow);
  const marks = Array.from({ length: count }, (_, i): Mark => {
    // The first one of the back row says nothing.
    if (i || !backRow) metres += fromByte(bytes[from + i * 2], STEP);
    return { metres, side: fromByte(bytes[from + i * 2 + 1], SIDES[road]) };
  });
  // It has to have driven the lap it claims.
  if (Math.abs(marks[count - 1].metres - track.length) > 12) return null;
  return { road, level, form, mud, kind, team, time, name, marks };
}
