// When somebody is asked to keep the game on their phone, and how it gets there. At the wrong moment such a question only drives people away.

/** On so many days মামা asks. After that it is up to the player. */
export const DAYS = 3;

/** What he asks with: after a win, when somebody has come back, and for the last time. */
export type Question = 'keepWon' | 'keepBack' | 'keepLast';

/** `saved` is what `save` was last given. */
export function createAsking(saved: string | null, save: (text: string) => void) {
  let kept: Record<string, unknown> = {};
  try {
    kept = JSON.parse(saved ?? '{}') ?? {};
  } catch {
    // Nobody has asked yet.
  }
  const count = (n: unknown) => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0);
  /** The last day somebody was here, on how many days they were asked, and when last. */
  let [seen, asked, last] = [count(kept.seen), count(kept.asked), count(kept.last)];
  let [installed, moved] = [kept.installed === true, kept.moved === true];
  const keep = () => save(JSON.stringify({ seen, asked, last, installed, moved }));

  return {
    /** Somebody opens the game; `today` counts days. Whether they were here on an earlier one. */
    open(today: number): boolean {
      const before = seen;
      seen = today;
      keep();
      return before > 0 && before < today;
    },
    /** What to ask with, if today is a day to ask. `won` when the player has just won. */
    ask(today: number, won: boolean): Question | null {
      if (installed || asked >= DAYS || last === today) return null;
      [asked, last] = [asked + 1, today];
      keep();
      return asked === DAYS ? 'keepLast' : won ? 'keepWon' : 'keepBack';
    },
    isInstalled: () => installed,
    /** The game was installed, or is not on the phone any more. */
    settle(is: boolean) {
      if (installed === is) return;
      installed = is;
      keep();
    },
    /** True once: the first time the game is opened from its icon. */
    moveIn(): boolean {
      if (moved) return false;
      moved = true;
      keep();
      return true;
    },
  };
}

/** How to install by hand: through the menu of the browser, or the share button of an iPhone. Browsers inside other apps cannot, but on Android they can open Chrome. */
export type Way = 'menu' | 'share' | 'chrome';
const INSIDE = /; wv\)|FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat/;

/** Null where there is no way. `agent` is what the browser calls itself, and `fingers` how many it can feel: an iPad calls itself a Mac. */
export function wayOf(agent: string, fingers: number): Way | null {
  if (/Android/.test(agent)) return INSIDE.test(agent) ? 'chrome' : 'menu';
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && fingers > 1)) return INSIDE.test(agent) ? null : 'share';
  return null;
}
