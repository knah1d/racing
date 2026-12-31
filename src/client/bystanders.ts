// Villagers beside the road with a mind of their own. They have no mike, so only a cart that passes close by hears them:
// বল্টু from the tea stall, who is the player's friend; an old man who drove better in his day; an auntie with hens;
// a cheeky child; and those who came for কালু and for the জমিদার.
import type { Prediction } from '../net/prediction.ts';
import lines from './fans.json';
import type { Moment } from './moments.ts';
import { createRepertoire, type Lines, type Saying } from './repertoire.ts';
import type { Place } from './village.ts';

type Clip = readonly [text: string, start: number, seconds: number];
const { me: _driver, ...cast } = lines;
/** Every line under its own name: `kid-behind`. */
type Line = { [Who in keyof typeof cast]: `${Who}-${Extract<keyof (typeof cast)[Who], string>}` }[keyof typeof cast];
const LINES = Object.fromEntries(Object.entries(cast).flatMap(([who, all]) => Object.entries(all).map(([about, clips]) => [`${who}-${about}`, clips as unknown as readonly Clip[]]))) as Lines<Line>;

/** Besides the moments of the race: the oxen are out of breath, the driver still smells of his biri, or nothing in particular. */
export type Sight = Moment | 'tired' | 'early' | 'any';
/** Who has something to say about it. */
const ABOUT: Partial<Record<Sight, readonly Line[]>> = {
  pass: ['boltu-pass'],
  lost: ['boltu-passed'],
  lead: ['boltu-lead', 'dadu-lead', 'khala-lead'],
  behind: ['boltu-behind', 'dadu-behind', 'khala-behind', 'kid-behind'],
  duel: ['dadu-close'],
  tired: ['boltu-tired'],
  early: ['kid-biri'],
  any: ['dadu-any', 'khala-any', 'kid-any'],
};
/** What the supporters of the computer's drivers shout, when theirs passes the player and when he is passed. */
const SIDES: Record<string, readonly [glad: Line, sorry: Line]> = {
  kalu: ['kalufan-kalu', 'kalufan-notkalu'],
  jomidar: ['lathi-jomidar', 'lathi-notjomidar'],
  rahim: ['kid-rahim', 'kid-rahim'],
};
/** How far away somebody may stand and still be heard, in metres, and how far ahead of the oxen or behind them. */
const NEAR = 26;
const [BEFORE, AFTER] = [24, -4];
/** So many other lines are heard before one comes again. */
const BEFORE_AGAIN = 9;

export function createBystanders(hail: (text: string, start: number, seconds: number, from: Place) => void) {
  const repertoire = createRepertoire(LINES, {}, BEFORE_AGAIN);

  return {
    /** Lets somebody say something about what they see. Returns it, or null when nobody near has anything to say. */
    see(sight: Sight, { self, selfId, heat }: Prediction, crowds: readonly Place[]): Saying<Line> | null {
      if (!self) return null;
      const { x, z, heading } = self.cart;
      const off = (place: Place) => Math.hypot(place.x - x, place.z - z);
      const [from] = crowds.filter((place) => {
        const ahead = (place.x - x) * Math.sin(heading) + (place.z - z) * Math.cos(heading);
        return off(place) < NEAR && ahead > AFTER && ahead < BEFORE;
      }).sort((a, b) => off(a) - off(b));
      if (!from) return null;
      const order = heat.order();
      const at = order.indexOf(selfId);
      // Whoever has just passed the player is in front of them, and whoever was passed is behind.
      const other = SIDES[order[sight === 'lost' ? at - 1 : at + 1]];
      const theirs = other && (sight === 'lost' ? [other[0]] : sight === 'pass' ? [other[1]] : []);
      const fitting = [...(ABOUT[sight] ?? []), ...(theirs ?? [])];
      for (const line of fitting.sort(() => Math.random() - 0.5)) {
        // One of the child's lines about his grandfather is for when he is in front.
        const saying = repertoire.say(line, false, line === 'kid-rahim' ? (i) => i === Number(sight === 'lost') : undefined);
        if (!saying) continue;
        hail(saying.text, saying.start, saying.seconds, from);
        return saying;
      }
      return null;
    },
  };
}
