// Who has the mike, and when: মাইক মামা, who makes fun of the player, and ফুলি, who is on their side and takes it from him.
// Those beside the road speak in turn with them, so that only one is heard at a time and the moments that matter are not talked away.
import type { Prediction } from '../net/prediction.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { leftBy } from '../sim/fair.ts';
import { createBystanders, type Sight } from './bystanders.ts';
import { callOf } from './calls.ts';
import type { Shown } from './cartModel.ts';
import fuliLines from './fuli.json';
import type { Host, Mood } from './hosts.ts';
import { el } from './input.ts';
import { createMama, type Outcome } from './mama.ts';
import lines from './mama.json';
import { createStory, look, tension, type Moment, type Scene } from './moments.ts';
import { createRepertoire, type Lines, type Saying } from './repertoire.ts';
import type { createSound, Part } from './sound.ts';
import { t } from './text.ts';
import type { Place } from './village.ts';
import type { createVoices } from './voices.ts';

type Joke = keyof typeof lines;
/** What মামা says about keeping the game on the phone. */
export type Advice = Extract<Joke, `keep${string}`>;
type Cheer = keyof typeof fuliLines;
type Said = Pick<Saying<string>, 'moment' | 'text' | 'start' | 'seconds'>;

/** 1 waits until it has been quiet for a while, 2 only until nobody speaks, and 3 for nobody at all. */
type Weight = 1 | 2 | 3;
/** Who has something to say about each moment, and how often, 0..1; the rest of the time nobody does. The end of the race is for ফুলি alone. */
const TELLERS: Record<Moment, { weight: Weight; fuli: number; mama?: readonly [Joke, number]; crowd?: number }> = {
  go: { weight: 2, fuli: 0.75 },
  pass: { weight: 1, fuli: 0.25, mama: ['pass', 0.25], crowd: 0.4 },
  lost: { weight: 1, fuli: 0.2, mama: ['passed', 0.3], crowd: 0.4 },
  lead: { weight: 1, fuli: 0.3, mama: ['lead', 0.3], crowd: 0.4 },
  behind: { weight: 1, fuli: 0.35, mama: ['last', 0.25], crowd: 0.4 },
  comeback: { weight: 2, fuli: 1 },
  duel: { weight: 2, fuli: 0.55, mama: ['close', 0.2], crowd: 0.25 },
  near: { weight: 3, fuli: 1 },
  final: { weight: 3, fuli: 1 },
  late: { weight: 2, fuli: 1 },
};
/** How often মামা has something to say about what else happens, 0..1. Never always, so nobody can tell when he will. */
const CHANCE: Partial<Record<Joke, number>> = {
  slow: 0.6, bump: 0.5, bumps: 0.9, tired: 0.6, tilt: 0.7, field: 0.6, mud: 0.5, sand: 0.5, water: 0.8, missed: 0.5, ate: 0.2, wrong: 1, still: 0.9,
};
/** Seconds of peace after somebody has spoken in a race, after a shout from beside the road, and after the bet at the start. */
const PEACE = [8, 14] as const;
const SHORTER = [5, 9] as const;
const STARTING = 1;
/** They wait this long for silence. Later the joke is stale. */
const FRESH = 3;
/** The same thing is not worth a word again for this many seconds. */
const AGAIN = 40;
/** Seconds until somebody says something for no reason, in a race and to a player who does not start one. */
const BORED = 9;
const DOZING = 24;
/** With less than this to go only the name is short enough to be screamed, in seconds. */
const SCREAM = 3.8;
/** So many other lines of ফুলি are heard before one comes again, except where she has to say something. */
const BEFORE_AGAIN = 16;
/** So long ফুলি is sad about a race that was lost, in seconds. */
const CONSOLED = 5;
/** Closer than this is lost by a hair, in ticks. */
const HAIR = 60;
/** How quickly the crowd gets excited, and calms down, per second. */
const RISING = 1.6;
/** Seconds a line is up when it has not been recorded: about how long it takes to read. */
export const reading = (text: string) => 1.4 + text.length * 0.055;
const between = ([from, to]: readonly [number, number]) => from + Math.random() * (to - from);
/** The number of this day, where the player is. */
export const today = () => Math.floor(Date.now() / 864e5 - new Date().getTimezoneOffset() / 1440);
const NAME_ONLY: Said = { moment: 'call', text: '{name}!', start: 0, seconds: 0 };
const DRAWN_OUT = ['call', 'final', 'win', 'named'];

/** What ফুলি's face says while the player is racing. */
function moodIn({ clock, at, share, left, behind, ahead }: Scene): Mood {
  if (clock < 2) return 'wave';
  const close = Math.min(ahead, behind) < 1.2;
  // Near the end she cannot look at a race that hangs by a hair.
  if (left < 9) return close ? 'hide' : at ? 'worry' : 'cheer';
  if (share < 0.25) return 'wave';
  return at ? 'worry' : 'idle';
}

/** `player` says what the player is called. */
export function createAnnouncer(sound: ReturnType<typeof createSound>, voices: ReturnType<typeof createVoices>, player: () => string) {
  const mama = createMama(lines as unknown as Lines<Joke>, localStorage.getItem('mama'), (text) => localStorage.setItem('mama', text));
  let kept = {};
  try {
    kept = JSON.parse(localStorage.getItem('fuli') ?? '{}') ?? {};
  } catch {
    // She starts all over again.
  }
  const fuli = createRepertoire(fuliLines as unknown as Lines<Cheer>, kept, BEFORE_AGAIN);
  const bystanders = createBystanders(voices.hail);
  const [box, words] = [el('mama'), el('mama-says')];
  let on = localStorage.getItem('teasing') !== 'off';
  if (on) sound.hire();
  let time = 0;
  /** Until when the words are up, how much they matter, and when somebody may speak for no good reason again. */
  let until = 0;
  let weight = 0;
  let next = 0;
  let counting = false;
  /** Who wants to say what, how long it is still worth it, how much it matters, and the recording it needs. */
  let waiting: { who: Host | 'crowd'; saying: () => Said | null; from: number; to: number; weight: Weight; needs?: string | null }[] = [];
  let heat: Prediction['heat'] | null = null;
  let story = createStory();
  let excitement = 0;
  let holder: Host = 'mama';
  /** Whether the words hang on a sign already, and need not be put up twice. */
  let onSign = false;
  let mood: Mood = 'wave';
  let consoled = 0;
  let silent = false;
  let hurried = false;
  let hits = 0;
  let stopped = false;
  /** Whether ফুলি has had the mike in this race, and whether a name has been admired. */
  let taken = false;
  let admired = false;
  let was = { at: 0, jolt: 0, winded: false, tilted: false, field: false, mud: false, ate: 0 };
  /** Since when the player has been in this place, and stood still or gone the wrong way. */
  let since = { place: 0, still: 0, wrong: 0, start: 0 };
  let passedBy = -1;
  const told = new Map<string, number>();

  const plan = (who: Host | 'crowd', saying: () => Said | null, delay = 0, patience = FRESH, weight: Weight = 1) => {
    if (on) waiting.push({ who, saying, from: time + delay, to: time + delay + patience, weight });
  };
  const cheer = (moment: Cheer, must = false, only?: (i: number) => boolean) => {
    const saying = fuli.say(moment, must, only);
    if (saying) localStorage.setItem('fuli', JSON.stringify(fuli.memory()));
    return saying;
  };
  /** How the player's name is called, if the village knows it. Fetched when it is new. */
  let learnt = '';
  function call() {
    const known = callOf(player());
    if (known && learnt !== known.key) sound.learn(`names/${(learnt = known.key)}`);
    return known;
  }
  const quiet = () => time >= next && !waiting.length;
  /** Something happened that মামা could tease about. */
  function notice(moment: Joke) {
    if (silent || !quiet() || time - (told.get(moment) ?? -Infinity) < AGAIN) return;
    told.set(moment, time);
    if (Math.random() < CHANCE[moment]!) plan('mama', () => mama.say(moment));
  }
  /** Something that somebody beside the road could remark on. */
  function see(sight: Sight, race: Prediction, crowds: readonly Place[], delay = 0) {
    plan('crowd', () => {
      const saying = bystanders.see(sight, race, crowds);
      if (saying) told.set(sight, time);
      // She does not like the auntie's question at all.
      if (saying?.moment === 'khala-lead') plan('fuli', () => cheer('jealous', true), saying.seconds + 0.15, 2, 3);
      return saying;
    }, delay);
  }
  /** A moment of the race has come. */
  function tell(moment: Moment, { at, of, left }: Scene, race: Prediction, crowds: readonly Place[]) {
    const { weight, fuli, mama: joke, crowd = 0 } = TELLERS[moment];
    if (weight === 1 ? silent || !quiet() : silent && moment === 'go') return;
    // What wanted to be said until now is no news any more.
    if (weight > 1) waiting = waiting.filter((turn) => turn.weight > weight || turn.from > time);
    const luck = Math.random();
    const planned = time;
    const last = at === of - 1;
    if (luck < fuli) {
      // The first time somebody has to give her the mike.
      const line = () => {
        if (moment === 'final' && left - (time - planned) < SCREAM && call()) return NAME_ONLY;
        // Only whoever comes in last is told that they are number one all the same.
        return (moment === 'go' && hurried ? cheer('again') : null) ?? cheer(moment, true, moment === 'late' && !last ? (i) => i === 0 : undefined);
      };
      const grabs = !taken && weight < 3 && moment !== 'go' && Math.random() < 0.5;
      plan('fuli', !grabs ? line : () => {
        const grab = cheer('mike', true)!;
        plan('fuli', line, grab.seconds + 0.1, 2, 3);
        return grab;
      }, 0, FRESH, weight);
      if (!taken && weight === 1 && Math.random() < 0.5) plan('mama', () => mama.say('taken'), 2, 9);
      taken = true;
    } else if (joke && luck < fuli + joke[1]) plan('mama', () => mama.say(joke[0]), 0, FRESH, weight);
    else if (luck < fuli + (joke?.[1] ?? 0) + crowd) see(moment, race, crowds);
  }
  /** A bet lost on the way is said at once. */
  function lost() {
    waiting = [];
    plan('mama', () => mama.say('dareLost', true), 0.3, 6, 2);
  }
  /** Puts somebody's words up and lets them be heard. */
  function speak(who: Host, { moment, text, start, seconds }: Said) {
    const known = text.includes('{name}') ? call() : null;
    const line: Part = [who, start, seconds];
    // There is time for a long call only when nothing comes after it, or when it is what the whole village waits for.
    const name: Part[] = known ? [[`names/${known.key}`, ...known[who === 'mama' || DRAWN_OUT.includes(moment) ? who : 'quick']]] : [];
    const parts = text.startsWith('{name}') ? [...name, line] : [line, ...name];
    // The words stay a little longer than the voice.
    const length = 0.5 + (sound.announce(parts) || parts.reduce((sum, [, , lasts]) => sum + lasts, 0) || reading(text));
    voices.wait(length);
    holder = who;
    onSign = false;
    words.textContent = t(text, { name: player() });
    box.classList.toggle('fuli', who === 'fuli');
    until = time + length;
    box.hidden = false;
  }

  /** Cuts off whatever is said or was about to be. */
  function hush() {
    waiting = [];
    until = 0;
    sound.unplug();
  }

  return {
    isOn: () => on,
    toggle() {
      on = !on;
      localStorage.setItem('teasing', on ? 'on' : 'off');
      if (on) return sound.hire();
      hush();
      mama.spare();
    },
    /** 0..1: how much there is to be excited about. */
    thrill: () => excitement,
    /** Who is talking into the mike. */
    speaker: (): Host | null => (time < until - 0.45 && weight ? holder : null),
    /** For how many seconds somebody is still talking into the mike. */
    busy: () => (weight ? Math.max(0, until - time) : 0),
    /** Whether মামা has just lost his mike. */
    sulks: () => holder === 'fuli' && time < until + 4,
    /** How ফুলি feels about it all. She does not stay sad for long: there is always another race. */
    mood: () => (mood === 'sad' && time > consoled ? 'wave' : mood),
    /** Picks what মামা says in the film before a race, so that it can be cut to fit. */
    cast(moment: 'tease' | 'tea') {
      if (!on) return null;
      // Fetched now, the name is here by the time it is called.
      call();
      return mama.say(moment, true);
    },
    hush,
    /** Says it at once. */
    tell(saying: Said) {
      weight = 3;
      speak('mama', saying);
    },
    /** Has মামা say something about keeping the game on the phone, at once, and returns the words. `written` when they are on the sign at home. */
    advise(moment: Advice, written = false): string {
      const saying = mama.say(moment, true)!;
      if (on) {
        hush();
        weight = 3;
        speak('mama', saying);
        box.hidden = onSign = written;
      }
      return saying.text;
    },
    /** The driver stands on the cart: now everybody hears who that is. After the leap alone it may be a joke instead. */
    introduce(whole: boolean) {
      if (!on) return;
      const known = call();
      const moment = !whole && Math.random() < 0.5 ? 'hop' : known && sound.has(`names/${known.key}`) ? 'enter' : 'enterAny';
      // Whoever has just burnt himself finishes his sentence first.
      plan('mama', () => mama.say(moment, true), 0, 4, 3);
      // The next biri was behind his ear.
      if (whole && Math.random() < 0.5) plan('mama', () => mama.say('ear', true), 12, 14);
    },
    /** Somebody opened the game. `greeted` when he has spoken to them already: then he only remembers the day. `owed` is which of the rivals they still have to beat and `wanted` which ox one of them wants back, -1 for none. */
    greet(greeted: boolean, owed: number, wanted: number) {
      if (greeted) mama.greet(today());
      else plan('mama', () => mama.greet(today(), owed, wanted), 1.2, 8);
    },
    /** The player has written or chosen another name. The first time she has something to say about it; after that she only tries how it sounds. */
    named() {
      if (!on) return;
      hush();
      const known = call();
      if (!known && admired) return;
      const first = !admired;
      admired = true;
      waiting.push({ who: 'fuli', saying: () => (first ? cheer('named') : null) ?? NAME_ONLY, from: time, to: time + 4, weight: 3, needs: known && `names/${known.key}` });
    },
    /** A race is about to begin. `learning` when it is the player's first, `again` when they could not wait for it, and `shown` when everybody has just been introduced. */
    begin(learning: boolean, again: boolean, shown: boolean) {
      if (shown) waiting = [];
      // What he was saying about the last race is no news any more.
      else hush();
      [silent, hurried, taken] = [learning, again, false];
      mama.spare();
      call();
      if (!on || learning) return;
      const bet = mama.wager();
      plan('mama', () => (again && Math.random() < 0.5 && mama.bet()?.startsWith('betNo') ? mama.say('again') ?? bet : bet), shown ? 6 : 0.25, 8, 2);
    },
    /** The player leaves a race that is not over. */
    left: () => plan('mama', () => mama.say('quit'), 0.6, 4),
    /** The player has crossed the line. The driver shouts first. */
    arrived(won: boolean) {
      hush();
      [mood, consoled] = [won ? 'cheer' : 'sad', time + CONSOLED];
      if (won) plan('fuli', () => cheer('win', true), 1.7, 5, 2);
    },
    /** The race is over for the player, and in `delay` seconds the camera is theirs again. Returns what মামা has to pay. */
    end(outcome: Outcome, delay: number): number {
      if (!on) return 0;
      consoled += delay;
      for (const turn of waiting) turn.to += delay;
      const { sayings, pay } = mama.settle(outcome);
      const known = call();
      // What he has to say about a win can also be the winner's name.
      if (sayings[0]?.moment === 'win' && known?.mama[1] && Math.random() < 0.5) sayings[0] = mama.say('crown', true)!;
      sayings.forEach((saying, i) => plan('mama', () => saying, delay + 0.9 + i, 14, 2));
      if (!outcome.won && Math.random() < 0.65) {
        const kind = sayings[0]?.moment === 'kind';
        const near = outcome.gap !== null && outcome.gap < HAIR;
        // Whoever keeps losing is not teased by her either.
        plan('fuli', () => (near ? cheer('hair') : null) ?? cheer('lose', true, kind ? (i) => i > 0 : undefined), delay + 2.5, 14, 2);
      }
      since.start = time;
      return pay;
    },
    /** Call once per frame while the race goes on. `under` is what is under the player's wheels, `wrong` that they drive back, and `crowds` who stands beside this road. */
    follow(race: Prediction, under: Shown['on'], wrong: boolean, crowds: readonly Place[], dt: number) {
      const { self, selfId, track, riders } = race;
      const scene = look(race);
      if (!self || !scene || !race.running) {
        [excitement, mood] = [0, 'wave'];
        return;
      }
      if (!race.heat.finished.has(selfId)) mood = moodIn(scene);
      excitement += (tension(scene) - excitement) * (1 - Math.exp(-RISING * dt));
      if (!on) return;
      const { cart } = self;
      const order = race.heat.order();
      const at = order.indexOf(selfId);
      const { clock, laps } = race.heat;
      const now = { at, jolt: cart.jolt, winded: cart.winded, tilted: Math.abs(cart.tilt) > 0.55, field: cart.offRoad, mud: cart.mud > 0.35, ate: cart.ate };
      if (heat !== race.heat) {
        heat = race.heat;
        story = createStory();
        [was, hits, stopped] = [now, 0, false];
        since = { place: time, still: time, wrong: time, start: time };
        told.clear();
        next = time;
      }
      counting = clock < 0;
      if (clock < 0 || cart.lap > laps) return void (was = now);
      const started = clock > 3 * TICK_RATE;

      if (now.jolt > 0.2 && now.jolt > was.jolt + 0.08) {
        hits++;
        if (hits === 2 && Math.random() < 0.3 && quiet() && !silent) plan('fuli', () => cheer('knock'));
        else notice(hits > 2 ? 'bumps' : 'bump');
      }
      if (now.winded && !was.winded) {
        if (mama.slip()) lost();
        else if (quiet() && !silent && Math.random() < 0.25) see('tired', race, crowds, 0.8);
        else notice('tired');
      }
      if (now.tilted && !was.tilted) notice('tilt');
      if (now.mud && !was.mud) notice(under === 'sand' || under === 'water' ? under : 'mud');
      else if (now.field && !was.field && !track.bank) notice('field');
      if (now.ate > was.ate) notice('ate');
      const missed = leftBy(cart, track, [...riders.values()].map((rider) => rider.cart));
      if (missed >= 0 && missed !== passedBy) notice('missed');
      passedBy = missed;

      const moment = story.next(scene, dt);
      if (moment) tell(moment, scene, race, crowds);
      if (at !== was.at) since.place = time;
      const held = time - since.place;
      const behind = at === order.length - 1;
      if (started && clock < 6 * TICK_RATE && behind && held > 2) notice('slow');
      // Whoever smokes among children hears about it.
      if (started && clock < 20 * TICK_RATE && !told.has('early') && quiet() && !silent && Math.random() < dt * 0.12) {
        see('early', race, crowds);
      }
      if (Math.abs(cart.speed) > 0.6 || !started) since.still = time;
      if (time - since.still > 4) notice('still');
      if (!wrong) since.wrong = time;
      if (time - since.wrong > 1.2) notice('wrong');
      if (!silent && time > next + BORED) {
        const idle: Joke[] = held > 8 && !at ? ['lead', 'rare'] : held > 8 && behind ? ['last', 'rare'] : ['rare'];
        if (Math.random() < 0.5) see('any', race, crowds);
        else plan('mama', () => mama.say(idle[Math.floor(Math.random() * idle.length)]) ?? mama.say('rare'));
        next = time;
      }
      was = now;
    },
    /** Call every frame. `resting` while a menu or the results are open, `paused` when that stops a race against the computer. */
    update(dt: number, resting: boolean, paused: boolean) {
      time += dt;
      if (paused && !stopped && !silent && Math.random() < 0.5) plan('mama', () => mama.say('pause'), 0.5, 2);
      stopped ||= paused;
      if (!resting) since.start = time;
      else if (time - since.start > DOZING) {
        since.start = Infinity;
        plan('mama', () => mama.say('idle'));
      }
      box.hidden = time >= until || weight === 0 || onSign;
      const turn = waiting.reduce<(typeof waiting)[number] | undefined>((first, other) => (time < other.from || (first && first.weight >= other.weight) ? first : other), undefined);
      if (!turn || (turn.needs && !sound.has(turn.needs) && time < turn.to)) return;
      // Nobody talks into what is said on the road or on the mike, but for the end of the race.
      const quiet = time >= until + 0.4 && voices.silent();
      if (!quiet && (turn.weight < 3 || (weight === 3 && time < until))) {
        if (time > turn.to) waiting = waiting.filter((other) => other !== turn);
        return;
      }
      waiting = waiting.filter((other) => other !== turn);
      const saying = turn.saying();
      if (!saying) return;
      if (turn.who === 'crowd') {
        [until, weight] = [time + saying.seconds, 0];
        next = until + between(SHORTER);
        return;
      }
      weight = turn.weight;
      speak(turn.who, saying);
      next = until + (counting ? STARTING : between(PEACE));
    },
  };
}
