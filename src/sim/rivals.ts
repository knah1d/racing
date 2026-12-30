// The computer's drivers. They get the same oxen, cart and breath as the player, and
// drive the whole race at the level they started it: no catching up, no waiting.
import { autopilot, place } from './autopilot.ts';
import type { CartInput, CartState } from './cart.ts';
import { LAPS } from './heat.ts';
import { dryLine } from './mud.ts';
import { track, type Track } from './track.ts';

export const TOP_LEVEL = 10;

export interface Character {
  id: string;
  name: string;
  /** How much better or worse than the level: the levels run from 0 to 1. */
  talent: number;
  /** Which cart they drive. */
  kind: number;
  /** Which part of the road they like, in metres right of the middle. */
  side: number;
  /** Breath at which a gallop starts, and at which it stops. */
  from: number;
  until: number;
}

export const CHARACTERS: readonly Character[] = [
  // Gallops at once, until the oxen are breathless: quick away, then tired.
  { id: 'kalu', name: 'কালু', kind: 1, talent: 0.16, side: -2, from: 0.35, until: 0 },
  { id: 'jomidar', name: 'জমিদার', kind: 3, talent: 0.06, side: -0.4, from: 0.7, until: 0.08 },
  // Never tires them, and never hurries.
  { id: 'rahim', name: 'রহিম চাচা', kind: 0, talent: 0.02, side: 2, from: 0.75, until: 0.35 },
];

/** How hard they push the oxen between gallops, at the lowest and the highest level. */
const EFFORT = [0.6, 1] as const;
/** Two carts side by side need this much room, in metres. */
const CART_WIDTH = 2.7;
const EDGE = track.halfWidth - 1;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export class Rival {
  private readonly character: Character;
  private readonly effort: number;
  private galloping = false;
  private side: number | null = null;

  /** `random` gives every race a slightly different form of the day. */
  constructor(character: Character, level: number, random: () => number) {
    this.character = character;
    const skill = (level - 1) / (TOP_LEVEL - 1) + character.talent + (random() - 0.5) * 0.2;
    this.effort = EFFORT[0] + (EFFORT[1] - EFFORT[0]) * clamp(skill, 0, 1);
  }

  /** `mud` is what lies on the road in this race. */
  drive(cart: CartState, others: Iterable<CartState>, mud?: Track['mud']): CartInput {
    // Even the hasty ones have learnt by the last lap.
    const { from, until } = cart.lap < LAPS ? this.character : { from: 0.7, until: Math.max(0.08, this.character.until) };
    this.galloping = !cart.winded && cart.stamina > (this.galloping ? until : from);
    return autopilot(cart, 'smart', {
      side: this.steerClear(cart, others, mud),
      effort: this.effort,
      gallop: this.galloping,
    });
  }

  /** Keeps to their part of the road, or beside a cart that is in the way. */
  private steerClear(cart: CartState, others: Iterable<CartState>, mud: Track['mud']): number {
    const here = place(cart);
    this.side ??= here.side;
    let wanted = dryLine(mud, here.along, this.character.side, track.halfWidth);
    for (const other of others) {
      const there = place(other);
      const ahead = ((there.along - here.along + track.length * 1.5) % track.length) - track.length / 2;
      // Those further back must find their own way round.
      if (ahead < -3 || ahead > 12 || Math.abs(there.side - wanted) > CART_WIDTH) continue;
      const ways = [there.side - CART_WIDTH, there.side + CART_WIDTH].filter((side) => Math.abs(side) < EDGE + 0.5);
      if (ways.length) wanted = ways.reduce((a, b) => (Math.abs(a - here.side) < Math.abs(b - here.side) ? a : b));
    }
    // Moves over within a second or two, not at once.
    this.side += clamp(clamp(wanted, -EDGE, EDGE) - this.side, -0.04, 0.04);
    return this.side;
  }
}
