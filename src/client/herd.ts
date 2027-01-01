// The oxen that can be won from a rival, one at a time, in a race against him alone on his own road. He wants them back: on the first race
// of a new day, and now and then on the way up. Whoever loses one may race for it again at once. Kept on this phone.
import type { Coat } from './cartModel.ts';
import type { Duel } from '../net/computerRace.ts';

/** Whose road it is, and his two oxen in the order in which they are won. */
export const OWNERS = [{ road: 0, rival: 'kalu', whose: 'কালুর', oxen: [{ name: 'তুফান', coat: 'tufan' }, { name: 'ঝড়', coat: 'jhor' }] }] as const;
type Owner = (typeof OWNERS)[number];

/** What pulls the player's cart, for each of the TEAMS: whoever is won takes the place of one of their own. */
export const YOKES: readonly { name: string; trait: string; coats: readonly [Coat, Coat] }[] = [
  { name: 'ধলা ও লালু', trait: 'গুণ নাই, দোষও নাই', coats: ['dhola', 'lalu'] },
  { name: 'তুফান ও লালু', trait: 'জোরে ছোটে, কাদা সয় না', coats: ['tufan', 'lalu'] },
  { name: 'তুফান ও ঝড়', trait: 'ঝড়ের মতো ছোটে, কাদায় আটকায়', coats: ['tufan', 'jhor'] },
];
/** What pulls his own, by how many of them the player has. */
const LEFT: readonly (readonly [Coat, Coat])[] = [['tufan', 'jhor'], ['bura', 'jhor'], ['bura', 'dhusor']];

/** The levels from which each of his oxen can be won. */
const GATES = [5, 10] as const;
/** From here on he comes to get one back every so many levels. */
const [AGAIN, EVERY] = [15, 5];
/** Each time he is beaten he starts so many metres further ahead the next time, but never more than the most. */
const [FURTHER, MOST] = [4, 20];
/** For his own ox he drives as well as he can, on every level. */
const BEST = 10;
/** After so many lost races in a row he gets slower by so many levels, and it is another race. */
const [ENOUGH, SLOWER] = [3, 2];

/** A race for an ox. */
export interface Stake extends Duel {
  owner: Owner;
  /** Which of his oxen it is about. */
  ox: number;
  /** The ox is the player's, and he wants it back. */
  defended: boolean;
  form: number;
}

/** `saved` is what `save` was last given, and `today` counts days. */
export function createHerd(saved: string | null, save: (text: string) => void, today: () => number, random = Math.random) {
  let kept: Record<string, unknown> = {};
  try {
    kept = JSON.parse(saved ?? '{}') ?? {};
  } catch {
    // He has them all again.
  }
  const [owner] = OWNERS;
  const count = (n: unknown, most = Infinity) => (Number.isInteger(n) && (n as number) >= 0 ? Math.min(n as number, most) : 0);
  const draw = () => Math.floor(random() * 65536);
  /** How many of his oxen the player has; how often he was beaten for one; races for one lost in a row, and by how many levels he is slower for that. */
  let [mine, beaten, lost, ease] = [count(kept.mine, 2), count(kept.beaten), count(kept.lost), count(kept.ease)];
  /** The day and the highest round level of the last race for one. */
  let [day, mark] = [count(kept.day), count(kept.mark)];
  /** He has taken one back, which may be won again on any level. */
  let owed = kept.owed === true;
  /** An ox has just been won: now it is time to drive with it. */
  let fresh = kept.fresh === true;
  /** Whether the player drives with what they have won. */
  let yoked = kept.yoked !== false;
  let form = count(kept.form, 65535) || draw();
  const keep = () => save(JSON.stringify({ mine, beaten, lost, ease, day, mark, owed, fresh, yoked, form }));
  const round = (level: number) => Math.floor(level / EVERY) * EVERY;

  return {
    /** Which of the TEAMS the player has chosen, and how many of his oxen there are to choose. */
    team: () => (yoked ? mine : 0),
    won: () => mine,
    swap() {
      yoked = !yoked;
      keep();
    },
    /** What pulls the cart of a rival, if that is not always the same. */
    left: (id: string) => (id === owner.rival ? LEFT[mine] : null),
    /** The race for an ox that is due on this road, if there is one. */
    stake(road: number, level: number): Stake | null {
      if (road !== owner.road || fresh) return null;
      const wanted = mine < GATES.length && (owed || level >= GATES[mine]);
      const defended = !wanted && mine > 0 && (today() > day || (round(level) >= AGAIN && round(level) > mark));
      if (!wanted && !defended) return null;
      return {
        owner, defended, form, rival: owner.rival, ox: wanted ? mine : mine - 1,
        ahead: Math.min(MOST, beaten * FURTHER), strength: Math.max(1, BEST - ease), team: GATES.length - mine,
      };
    },
    /** The ox that can be won next on this road, and the level it takes. */
    next: (road: number) => (road === owner.road && mine < GATES.length ? { owner, ox: owner.oxen[mine], level: GATES[mine] } : null),
    /** An ordinary race has been driven on this road. */
    pass(road: number) {
      if (road !== owner.road || !fresh) return;
      fresh = false;
      keep();
    },
    /** A race for an ox is over. Returns whether he will be slower the next time. */
    settle({ defended }: Stake, won: boolean, level: number): boolean {
      [day, mark] = [today(), Math.max(mark, round(level))];
      if (won) {
        beaten++;
        ease = Math.max(0, ease - SLOWER);
        lost = 0;
        owed = false;
        if (!defended) [mine, fresh, yoked] = [mine + 1, true, true];
      } else {
        lost++;
        if (defended) [mine, owed, beaten] = [mine - 1, true, Math.max(0, beaten - 1)];
      }
      const slower = lost >= ENOUGH;
      if (slower) [lost, ease] = [0, ease + SLOWER];
      // The same race again, as long as it is not hopeless.
      if (won || slower) form = draw();
      keep();
      return slower;
    },
  };
}
