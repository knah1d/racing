// What everybody looks like: what they have chosen to wear, and what the last race left them with.
import { TEAMS } from '../sim/cart.ts';
import type { Heat } from '../sim/heat.ts';

/** What can be dressed up. */
export const PARTS = ['bells', 'horns', 'wheels', 'lungi', 'gamcha'] as const;
export type Part = (typeof PARTS)[number];
/** How many things there are for each part, besides leaving it plain. */
export const ITEMS_EACH = 4;

/** A look is one number: three bits for each part, 0 for plain. */
const shift = (part: Part) => PARTS.indexOf(part) * 3;
export const itemOf = (look: number, part: Part) => (look >> shift(part)) & 7;
export const withItem = (look: number, part: Part, item: number) => (look & ~(7 << shift(part))) | (item << shift(part));

/** Which of the TEAMS somebody shows, above all that. Among friends that is only for show: all oxen are equally strong there. */
const OXEN = PARTS.length * 3;
export const teamOf = (look: number) => look >> OXEN;
export const withTeam = (look: number, team: number) => (look & ~(7 << OXEN)) | (team << OXEN);

/** Turns anything a client may send into a look that can be drawn. */
export function cleanLook(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw >= 8 ** (PARTS.length + 1) || !TEAMS[teamOf(raw)]) return 0;
  return PARTS.every((part) => itemOf(raw, part) <= ITEMS_EACH) ? raw : 0;
}

/** The winner gets flowers round the neck; whoever came last wears a cooking pot on the head. */
export const [GARLAND, POT] = [1, 2];

/** What a race leaves its drivers with for the next one. */
export function prizes(heat: Heat): Map<string, number> {
  const order = heat.order();
  if (!heat.finished.size || order.length < 2) return new Map();
  return new Map([[order[0], GARLAND], [order[order.length - 1], POT]]);
}

/** What somebody wears at this moment. The flowers change hands at the finish line; the pot stays on until the next race. */
export function prizeNow(heat: Heat, id: string, before: number): number {
  if (!heat.finished.size) return before;
  if (heat.order()[0] === id) return GARLAND;
  return before === GARLAND ? 0 : before;
}
