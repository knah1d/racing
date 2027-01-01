// মাইক মামা, the man on the loudspeaker: what he remembers of the player, what he bets, and which of his lines fits.
// He makes fun of how somebody drives, never of who they are; and whoever keeps losing gets a kind word instead.
import { createRepertoire, type Lines, type Saying } from './repertoire.ts';

export type Dare = 'betLast' | 'betNoWin' | 'betFirst' | 'dareTired';
type Ending = 'oxWon' | 'oxLost' | 'avenged' | 'told' | 'ateMike' | 'streak' | 'win' | 'betrayed' | 'kind' | 'better' | 'hair' | 'lastHome' | 'ghost' | 'record' | 'lose' | 'paid';
type Greeting = 'hello' | 'back' | 'owed' | 'wants';
/** What this file itself makes him say. */
export type Own = Dare | Ending | Greeting;

/** How a race ended for the player. */
export interface Outcome {
  won: boolean;
  /** Nobody came in after them. */
  last: boolean;
  /** Ticks behind the one in front, if that is known. */
  gap: number | null;
  /** How the lap compares with their own best: 1 better, -1 worse, 0 when there is nothing to compare. */
  best: number;
  /** They have beaten the rival who had won the race before. */
  paid: boolean;
  /** Which of a rival's oxen the race was about, or null. */
  ox: number | null;
}

/** What he pays when he loses a bet, in annas. */
export const STAKE = 2;
/** So many other lines are heard before one comes again, except where he has to say something. */
const BEFORE_AGAIN = 26;
/** After this many lost races in a row he stops teasing. */
const ENOUGH = 3;
/** Closer than this is lost by a hair, in ticks. */
const HAIR = 60;

const HOW = { won: 0, middle: 1, last: 2 } as const;

/** `saved` is what `save` was last given. */
export function createMama<Moment extends string>(lines: Lines<Moment | Own>, saved: string | null, save: (text: string) => void, random = Math.random) {
  type Any = Moment | Own;
  let kept: Record<string, unknown> = {};
  try {
    kept = JSON.parse(saved ?? '{}') ?? {};
  } catch {
    // He forgets.
  }
  const count = (n: unknown) => (Number.isInteger(n) && (n as number) >= 0 ? (n as number) : 0);
  const repertoire = createRepertoire<Any>(lines, kept, BEFORE_AGAIN, random);
  let day = count(kept.day);
  /** Races won or lost in a row, and how the last one ended. */
  let [wins, losses] = [count(kept.wins), count(kept.losses)];
  let ended: number | null = kept.ended === undefined ? null : count(kept.ended);
  /** The bet on this race, and whether he ate his mike if he loses it. */
  let bet: Dare | null = null;
  let onTheMike = false;
  const keep = () => save(JSON.stringify({ day, wins, losses, ended, ...repertoire.memory() }));
  const any = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];

  function say(moment: Any, must = false, only?: number): Saying<Any> | null {
    const saying = repertoire.say(moment, must, only === undefined ? undefined : (i) => i === only);
    if (!saying) return null;
    if (moment === 'betNoWin') onTheMike = saying.i === lines.betNoWin.length - 1;
    keep();
    return saying;
  }

  return {
    say,
    bet: () => bet,
    /** For somebody who opens the game. `today` counts days, and `owed` is which of the rivals they still have to beat and `wanted` which ox one of them wants back, -1 for none. */
    greet(today: number, owed = -1, wanted = -1): Saying<Any> | null {
      const away = day ? today - day : 0;
      const first = !day;
      day = today;
      keep();
      if (first) return say('hello', true);
      if (away && wanted >= 0) return say('wants', true, wanted);
      if (away && owed >= 0) return say('owed', true, owed);
      if (away > 1) return say('back', true, 0);
      return away && ended ? say('back', true, 1) : null;
    },
    /** What he bets before a race, by how the last ones went; or good advice. */
    wager(): Saying<Any> | null {
      onTheMike = false;
      bet = null;
      // Then his first kind line is of more use: it tells how to drive.
      if (losses >= ENOUGH && random() < 0.5) return say('kind', true, 0);
      const dares: Dare[] =
        losses >= ENOUGH ? ['dareTired']
        : wins > 1 ? ['betFirst', 'betNoWin', 'dareTired']
        : ended === HOW.last ? ['betLast', 'betLast', 'dareTired']
        : ['betNoWin', 'betNoWin', 'dareTired'];
      bet = any(dares);
      return say(bet, true);
    },
    /** No bet, for a race that is only for learning. */
    spare: () => (bet = null),
    /** The player ran the oxen out of breath. Whether that lost a bet. */
    slip(): boolean {
      if (bet !== 'dareTired') return false;
      bet = null;
      return true;
    },
    /** The end of a race: what he has to say about it, in order, and what he owes. */
    settle({ won, last, gap, best, paid, ox }: Outcome): { sayings: Saying<Any>[]; pay: number } {
      const how = won ? HOW.won : last ? HOW.last : HOW.middle;
      const improved = ended !== null && how < ended;
      [wins, losses, ended] = [won ? wins + 1 : 0, won ? 0 : paid ? 1 : losses + 1, how];
      const beaten = { betLast: !last, betNoWin: won, betFirst: false, dareTired: true };
      const owes = !!bet && beaten[bet];
      const ending: Ending = won
        ? ox !== null ? 'oxWon' : bet === 'betFirst' ? 'told' : onTheMike ? 'ateMike' : paid ? 'avenged' : wins > 1 ? 'streak' : 'win'
        : bet === 'betFirst' ? 'betrayed'
        : paid ? 'avenged'
        : losses >= ENOUGH ? (improved ? 'better' : 'kind')
        : ox !== null ? 'oxLost'
        : gap !== null && gap < HAIR ? 'hair'
        : best > 0 ? 'record'
        : last ? 'lastHome'
        : best < 0 && random() < 0.4 ? 'ghost'
        : 'lose';
      bet = null;
      return { sayings: [say(ending, true, ending === 'oxLost' ? ox! : undefined), owes ? say('paid', true) : null].filter((saying) => saying !== null), pay: owes ? STAKE : 0 };
    },
  };
}
