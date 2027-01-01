// Whoever loses against the computer may race the same race again until the rival who won it is beaten: on the same road, with the same mud
// and everybody in the same form. Who is still to be paid back is kept on this phone, for each road.
import type { Setting } from '../sim/ghost.ts';
import { CHARACTERS } from '../sim/rivals.ts';
import { ROADS } from '../sim/track.ts';

/** Who won a race that the player lost, and what makes it the same race again. */
export interface Debt extends Pick<Setting, 'form' | 'mud'> {
  to: string;
}

/** After so many lost races in a row another one is better, and nobody laughs any more. */
const ENOUGH = 3;

/** `saved` is what `save` was last given. */
export function createRevenge(saved: string | null, save: (text: string) => void) {
  let kept: Record<string, unknown> = {};
  try {
    kept = JSON.parse(saved ?? '{}') ?? {};
  } catch {
    // All is forgiven.
  }
  const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  const debts = ROADS.map((_, road): Debt | null => {
    const { to, form, mud } = (Array.isArray(kept.debts) && kept.debts[road]) || {};
    return CHARACTERS.some(({ id }) => id === to) && whole(form) && whole(mud) ? { to, form, mud } : null;
  });
  /** Races lost since the player last beat somebody they had to. */
  let lost = whole(kept.lost) ? kept.lost : 0;

  return {
    /** Who is still to be beaten on this road, and in which race. */
    debt: (road: number): Debt | null => debts[road],
    /** A race has been driven; `order` is everybody, from first to last. Returns the rival who has been paid back with it. */
    settle({ road, form, mud }: Setting, order: readonly string[], player: string): string | null {
      const to = debts[road]?.to;
      const paid = to && order.indexOf(player) < order.indexOf(to) ? to : null;
      const won = order[0] === player;
      lost = won ? 0 : paid ? 1 : lost + 1;
      debts[road] = won || lost >= ENOUGH ? null : { to: order[0], form, mud };
      save(JSON.stringify({ debts, lost }));
      return paid;
    },
  };
}
