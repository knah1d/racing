// What somebody can say at each moment, and which of it the player has heard: a joke is only good the first time.

export type Lines<Moment extends string> = Record<Moment, readonly (readonly [text: string, start: number, seconds: number])[]>;

export interface Saying<Moment extends string> {
  moment: Moment;
  /** Which of the lines for that moment. */
  i: number;
  /** `{name}` in it stands for the player. */
  text: string;
  start: number;
  seconds: number;
}

/** `saved` is what `memory` last gave. So many other lines as `rest` says are heard before one comes again, except where something has to be said. */
export function createRepertoire<Moment extends string>(lines: Lines<Moment>, saved: { heard?: unknown; recent?: unknown }, rest: number, random = Math.random) {
  const names = (list: unknown) => (Array.isArray(list) ? list.filter((name) => typeof name === 'string') : []) as string[];
  const heard = new Set(names(saved.heard));
  let recent = names(saved.recent);
  return {
    memory: () => ({ heard: [...heard], recent }),
    /** One of the lines for this moment, best a new one; `only` picks which will do. Null when they were all heard lately, unless one `must` be said. */
    say(moment: Moment, must = false, only?: (i: number) => boolean): Saying<Moment> | null {
      const all = lines[moment].map((line, i) => ({ line, i, name: `${moment}-${i + 1}` })).filter(({ i }) => !only || only(i));
      const rested = all.filter(({ name }) => !recent.includes(name));
      const unheard = rested.filter(({ name }) => !heard.has(name));
      // Otherwise the one that was heard longest ago.
      const oldest = [...all].sort((a, b) => recent.indexOf(a.name) - recent.indexOf(b.name)).slice(0, 1);
      const from = unheard.length ? unheard : rested.length ? rested : must ? oldest : [];
      const choice = from[Math.floor(random() * from.length)];
      if (!choice) return null;
      const { name, i, line: [text, start, seconds] } = choice;
      heard.add(name);
      recent = [...recent.filter((other) => other !== name), name].slice(-rest);
      return { moment, i, text, start, seconds };
    },
  };
}
