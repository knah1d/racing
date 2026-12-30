// What the client and server say to each other.
import type { CartInput, CartState } from '../sim/cart.ts';

export const ROOM_NAME = 'race';
export const MAX_RIDERS = 8;
export const SERVER_PORT = 2567;
/** The server sends its state every this many ticks (20 times a second). */
export const TICKS_PER_SNAPSHOT = 3;
export const ROOM_CODE = /^[a-z0-9]{6}$/;

/** One tick of input. Inputs travel in order, so they need no sequence number. */
export type PackedInput = [throttle: number, brake: number, steer: number, urge: 0 | 1, reset: 0 | 1];

export interface RiderSnapshot {
  slot: number;
  /** How many of this rider's inputs the state already accounts for. */
  ack: number;
  /** The input the rider was last known to be holding. */
  input: CartInput;
  cart: CartState;
}

export type Snapshot = Map<string, RiderSnapshot>;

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
