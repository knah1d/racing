// The computer's drivers. They get the same oxen, cart and breath as the player, and
// drive the whole race at the level they started it: no catching up, no waiting.
import { autopilot, place } from './autopilot.ts';
import type { CartInput, CartState } from './cart.ts';
import { eaterOf, feedLine } from './fair.ts';
import { dryLine } from './mud.ts';
import { firmLine, nearBridge, sinkAt } from './river.ts';
import { halfAt, type Track } from './track.ts';

/** On this level the rivals drive as well as they can. There is no end after it. */
export const TOP_LEVEL = 10;
/** How many metres they start ahead on each of the ROADS, one level above the top after the other, and then the last three again and again. In the village they grow, as his oxen can be won there. Weighed so that whoever drives well can win all of them: on the river less would be worse, as they are in the way on the narrow bridge. */
const HEAD_STARTS = [[4, 8, 12, 8, 12, 16, 12, 16, 20], [10, 12, 14], [1, 2, 3]] as const;
/** So many levels later the same head start comes again. */
export const WAVE = 3;
export function headStart(road: number, level: number): number {
  const all: readonly number[] = HEAD_STARTS[road];
  const above = level - TOP_LEVEL - 1;
  if (above < 0) return 0;
  return all[above < all.length ? above : all.length - WAVE + (above % WAVE)];
}

export interface Character {
  id: string;
  name: string;
  /** Which cart they drive. */
  kind: number;
  /** Which part of the road they like, in metres right of the middle. */
  side: number;
  /** How hard they push the oxen between gallops on each of the ROADS, at the lowest and at the highest level. Weighed so that each of them wins now and then. */
  effort: readonly (readonly [low: number, high: number])[];
  /** Breath at which a gallop starts, and at which it stops. */
  from: number;
  until: number;
  /** The same for the last part of the race. */
  home: { from: number; until: number };
}

export const CHARACTERS: readonly Character[] = [
  // Gallops until the oxen are breathless, every time: quick away, then tired.
  { id: 'kalu', name: 'কালু', kind: 1, side: -2, effort: [[0.52, 0.93], [0.47, 0.96], [0.45, 1]], from: 0.8, until: 0, home: { from: 0.5, until: 0 } },
  // Paces them well, in the middle of the road.
  { id: 'jomidar', name: 'জমিদার', kind: 3, side: -0.4, effort: [[0.45, 0.92], [0.4, 0.95], [0.25, 0.68]], from: 0.7, until: 0.08, home: { from: 0.7, until: 0.08 } },
  // Saves their breath for the end, and comes from behind.
  { id: 'rahim', name: 'রহিম চাচা', kind: 0, side: 2, effort: [[0.65, 1], [0.6, 1], [0.53, 1]], from: 0.75, until: 0.35, home: { from: 0.2, until: 0.02 } },
];

/** The share of the race after which they drive for the finish. */
const HOME = 0.75;
/** With less effort than this the oxen would look as if they had stopped. */
const STROLL = 0.35;
/** Two carts side by side need this much room, in metres. */
const CART_WIDTH = 2.7;
/** Behind a cart that stands still they keep this pace, in m/s: oxen that stand cannot turn to go round it. */
const CREEP = 1.2;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export class Rival {
  private readonly character: Character;
  private readonly effort: number;
  private galloping = false;
  /** Ticks until they react to the start signal. */
  private dozing: number;
  private side: number | null = null;
  /** The share of the bundles at the fair that they go for. */
  private readonly appetite: number;

  /** `random` gives every race a slightly different form of the day. */
  constructor(character: Character, level: number, road: number, random: () => number) {
    this.character = character;
    const skill = (Math.min(level, TOP_LEVEL) - 1) / (TOP_LEVEL - 1);
    const [low, high] = character.effort[road];
    this.effort = clamp(low + (high - low) * skill + (random() - 0.5) * 0.1, STROLL, 1);
    this.dozing = Math.round(30 - 14 * skill);
    this.appetite = 0.3 + 0.7 * skill;
  }

  drive(track: Track, cart: CartState, others: Iterable<CartState>, laps: number): CartInput {
    const here = place(track, cart);
    const { from, until } = (cart.lap - 1 + here.along / track.length) / laps < HOME ? this.character : this.character.home;
    this.galloping = --this.dozing < 0 && !cart.winded && cart.stamina > (this.galloping ? until : from);
    const { side, behind } = this.steerClear(track, cart, here, others);
    const input = autopilot(track, cart, 'smart', { side, effort: this.effort, gallop: this.galloping });
    // No way round: keep to the pace of the one in front until there is one.
    if (behind === null || cart.speed < Math.max(behind, CREEP)) return input;
    return { ...input, urge: false, throttle: 0, brake: Math.max(input.brake, cart.speed > behind + 1.5 ? 0.35 : 0) };
  }

  /** Keeps to their part of the road, or beside whoever is in the way. `behind` is the speed of a cart that cannot be passed. */
  private steerClear(track: Track, cart: CartState, here: ReturnType<typeof place>, others: Iterable<CartState>): { side: number; behind: number | null } {
    this.side ??= here.side;
    const near = [...others].map((other) => {
      const there = place(track, other);
      const ahead = ((there.along - here.along + track.length * 1.5) % track.length) - track.length / 2;
      return { side: there.side, ahead, speed: other.speed };
      // Those further back must find their own way round.
    }).filter(({ ahead }) => ahead > -4 && ahead < 13);
    const free = (side: number) => near.every((other) => Math.abs(other.side - side) > CART_WIDTH - 0.05);
    // Nobody crosses over through a cart beside them.
    const open = (side: number) => near.every((other) => other.ahead > 5 || (other.side - here.side) * (other.side - side) > 0);
    const next = (here.along + 4 + cart.speed * 0.5) % track.length;
    const [leftmost, rightmost] = [1 - halfAt(track, next, -1), halfAt(track, next, 1) - 1];
    const { side: own } = this.character;
    const hungry = (index: number) => (cart.lap * 3 + index * 5 + CHARACTERS.indexOf(this.character) * 2) % 7 < this.appetite * 7 && !eaterOf(track.treats!, index, others);
    const wish = track.bank ? firmLine(track, next) + own * 0.35 * (1 - nearBridge(next))
      : track.treats ? feedLine(track, here.along, own, hungry) : dryLine(track.mud, here.along, own, track.halfWidth);
    const ways = [wish, ...near.flatMap(({ side }) => [side - CART_WIDTH, side + CART_WIDTH])]
      .filter((side) => side > leftmost - 0.5 && side < rightmost + 0.5 && free(side) && open(side));
    const cost = (side: number) => Math.abs(side - here.side) + (track.bank ? 6 * sinkAt(track, next, side) : 0);
    const [best = here.side] = ways.sort((a, b) => cost(a) - cost(b));
    // On the river bank it is better to stay behind somebody than to go round through deep sand.
    const content = free(wish) || (track.bank && cost(best) > 4);
    const wanted = content && open(wish) ? wish : best;
    // Moves over within a second or two, not at once. The firm track swings faster than that.
    const most = track.bank ? 0.07 : 0.04;
    this.side += clamp(clamp(wanted, leftmost, rightmost) - this.side, -most, most);
    const inFront = near.filter(({ side, ahead }) => ahead > 0 && ahead < 6 + Math.max(0, cart.speed - 5) && Math.abs(side - here.side) < CART_WIDTH * 0.75);
    return { side: this.side, behind: inFront.length ? Math.min(...inFront.map(({ speed }) => speed)) : null };
  }
}
