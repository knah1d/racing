// What the client and server say to each other.
import { TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';

export const ROOM_NAME = 'race';
/** How many friends a room can wait for. */
export const SEATS = [2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export const SERVER_PORT = 2567;
/** Error code for a room with no free cart. */
export const ROOM_FULL = 4290;
/** The server sends its state every this many ticks (20 times a second). */
export const TICKS_PER_SNAPSHOT = 3;
/** The same with more than four riders, when everybody is told about so many others. */
export const TICKS_PER_CROWDED_SNAPSHOT = 4;
/** Somebody else opened a room with this code first. */
export const CODE_TAKEN = 4291;
/** Four digits, which are easy to say on the phone. Links from before that have six letters. */
export const ROOM_CODE = /^(\d{4}|[a-z0-9]{6})$/;

/** One tick of input. Inputs travel in order, so they need no sequence number. */
export type PackedInput = [throttle: number, brake: number, steer: number, urge: 0 | 1, reset: 0 | 1];

/** Once somebody has finished, the others get this many ticks. */
export const CLOSING = 40 * TICK_RATE;

export interface RiderSnapshot {
  slot: number;
  /** How many of this rider's inputs the state already accounts for. */
  ack: number;
  /** The input the rider was last known to be holding. */
  input: CartInput;
  cart: CartState;
  /** The connection that drives this cart. Empty while the computer drives for somebody who dropped out. */
  session: string;
  name: string;
  /** Has the next road on their screen, and looks at it. */
  here: boolean;
  /** Has left the game for another app, perhaps to send the link. */
  away: boolean;
  /** Wants the next race to start. The first one waits until everybody does. */
  ready: boolean;
  /** When this rider finished, by the race clock; 0 before that. */
  finish: number;
  /** What they have chosen to wear, and what the last race left them with. */
  look: number;
  prize: number;
  /** Races won in this room. */
  wins: number;
}

export interface Snapshot {
  /** Counts the times everybody was put back on the grid. */
  round: number;
  /** False while waiting for the room to fill. */
  running: boolean;
  /** The results stand; only the next race is still to come. */
  over: boolean;
  clock: number;
  /** Which of the ROADS this race is on, and the next one; and the rider who may pick that. */
  road: number;
  nextRoad: number;
  picker: string;
  /** The seed of the mud on the road; 0 when it is dry. */
  mud: number;
  /** How many laps this race has, and the next one. */
  laps: number;
  nextLaps: number;
  /** The next race to start will be a muddy one. */
  rain: boolean;
  seats: number;
  /** For how many the ground at the start of this race is made. */
  places: number;
  /** The rider who may change the number of seats. */
  host: string;
  /** Ticks until the race starts without waiting any longer for the last to be ready; 0 if not counting. */
  wait: number;
  riders: Map<string, RiderSnapshot>;
}

const NAME_LENGTH = 14;

/** Makes a name fit to show to others: what a sign painter has no letters for is left out. May be empty. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const painted = raw.slice(0, 200).replace(/[^\p{L}\p{M}\p{N}\u200c\u200d.'’-]+/gu, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(painted)) return '';
  // Whole letters: Bangla vowel signs belong to the letter before them.
  const letters = [...new Intl.Segmenter('bn').segment(painted)];
  return letters.slice(0, NAME_LENGTH).map(({ segment }) => segment.slice(0, 8)).join('').trim();
}

export function packInput(input: CartInput): PackedInput {
  return [input.throttle, input.brake, input.steer, input.urge ? 1 : 0, input.reset ? 1 : 0];
}

/** Turns anything a client may send into a legal input. */
export function unpackInput(raw: unknown): CartInput {
  const [throttle, brake, steer, urge, reset] = Array.isArray(raw) ? raw : [];
  const clamp = (n: unknown, min: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(min, n)) : 0;
  return { throttle: clamp(throttle, 0), brake: clamp(brake, 0), steer: clamp(steer, -1), urge: urge === 1, reset: reset === 1 };
}
