// Lets মাইক মামা follow the race, and speak when there is something to say and nobody else is talking.
import type { Prediction } from '../net/prediction.ts';
import { place } from '../sim/autopilot.ts';
import { TICK_RATE } from '../sim/cart.ts';
import { aheadTo, eaterOf } from '../sim/fair.ts';
import { progress } from '../sim/heat.ts';
import type { Shown } from './cartModel.ts';
import { el } from './input.ts';
import { createMama, type Lines, type Outcome, type Saying } from './mama.ts';
import lines from './mama.json';
import type { createSound } from './sound.ts';
import { t } from './text.ts';
import type { createVoices } from './voices.ts';

type Moment = keyof typeof lines;

/** How often he has something to say about it, 0..1. Never always, so nobody can tell when he will. */
const CHANCE: Partial<Record<Moment, number>> = {
  slow: 0.6, passed: 0.7, pass: 0.6, bump: 0.5, bumps: 0.9, tired: 0.6, tilt: 0.7, field: 0.6, mud: 0.5, sand: 0.5, water: 0.8,
  missed: 0.5, ate: 0.2, wrong: 1, still: 0.9, lead: 0.7, last: 0.7, close: 1,
};
/** Seconds of peace after he has spoken in a race, and after his bet at the start. */
const PEACE = [8, 14] as const;
const STARTING = 2;
/** He waits this long for silence. Later the joke is stale. */
const FRESH = 3;
/** The same thing is not worth a word again for this many seconds. */
const AGAIN = 40;
/** Seconds until he says something for no reason, in a race and to somebody who does not start one. */
const BORED = 9;
const DOZING = 24;
/** Seconds a line is up when it has not been recorded: about how long it takes to read. */
const reading = (text: string) => 1.4 + text.length * 0.055;

export function createAnnouncer(sound: ReturnType<typeof createSound>, voices: ReturnType<typeof createVoices>) {
  const mama = createMama(lines as unknown as Lines<Moment>, localStorage.getItem('mama'), (text) => localStorage.setItem('mama', text));
  const [box, words, badge] = [el('mama'), el('mama-says'), el('mama-new')];
  let on = localStorage.getItem('teasing') !== 'off';
  if (on) sound.hire();
  let time = 0;
  /** Until when his words are up, and when he may tease again. */
  let until = 0;
  let next = 0;
  let counting = false;
  /** What he is about to say, how long it is still worth it, and what comes after it. */
  let waiting: { saying: () => Saying<Moment> | null; from: number; to: number }[] = [];
  let heat: Prediction['heat'] | null = null;
  let silent = false;
  let hits = 0;
  let stopped = false;
  let was = { at: 0, jolt: 0, winded: false, tilted: false, field: false, mud: false, ate: 0 };
  /** Since when the player has been in this place, and stood still or gone the wrong way. */
  let since = { place: 0, still: 0, wrong: 0, start: 0 };
  let rank = 0;
  let passedBy = -1;
  const told = new Map<Moment, number>();

  const plan = (saying: () => Saying<Moment> | null, delay = 0, patience = FRESH) => {
    if (on) waiting.push({ saying, from: time + delay, to: time + delay + patience });
  };
  /** Something happened that he could tease about. */
  function notice(moment: Moment) {
    if (time < next || waiting.length || time - (told.get(moment) ?? -Infinity) < AGAIN) return;
    told.set(moment, time);
    if (Math.random() < CHANCE[moment]!) plan(() => mama.say(moment));
  }
  /** A bet lost on the way is said at once. */
  function lost() {
    waiting = [];
    plan(() => mama.say('dareLost', true), 0.3, 6);
  }

  return {
    isOn: () => on,
    toggle() {
      on = !on;
      localStorage.setItem('teasing', on ? 'on' : 'off');
      if (on) return sound.hire();
      waiting = [];
      until = 0;
      mama.spare();
      sound.unplug();
    },
    /** Somebody opened the game. */
    greet: () => plan(() => mama.greet(Math.floor(Date.now() / 864e5 - new Date().getTimezoneOffset() / 1440)), 1.2, 8),
    /** A race is about to begin. `learning` when it is the player's first, and `hurried` when they could not wait for it. */
    begin(learning: boolean, hurried: boolean) {
      waiting = [];
      silent = learning;
      mama.spare();
      if (!on || learning) return;
      const bet = mama.wager();
      plan(() => (hurried && Math.random() < 0.5 && mama.bet()?.startsWith('betNo') ? mama.say('again') ?? bet : bet), 0.25, 8);
    },
    /** The player leaves a race that is not over. */
    left: () => plan(() => mama.say('quit'), 0.6, 4),
    /** The race is over for the player. Returns what he has to pay. */
    end(outcome: Outcome): number {
      if (!on) return 0;
      const { sayings, pay } = mama.settle(outcome);
      waiting = [];
      sayings.forEach((saying, i) => plan(() => saying, 0.9 + i, 14));
      since.start = time;
      return pay;
    },
    /** Call once per frame while the race goes on. `under` is what is under the player's wheels, `wrong` that they drive back. */
    follow(race: Prediction, under: Shown['on'], wrong: boolean) {
      const { self, selfId, track, riders } = race;
      if (!self || !on || !race.running) return;
      const { cart } = self;
      const order = race.heat.order();
      const at = order.indexOf(selfId);
      const { clock, laps } = race.heat;
      const now = { at, jolt: cart.jolt, winded: cart.winded, tilted: Math.abs(cart.tilt) > 0.55, field: cart.offRoad, mud: cart.mud > 0.35, ate: cart.ate };
      if (heat !== race.heat) {
        heat = race.heat;
        [was, hits, rank, stopped] = [now, 0, at, false];
        since = { place: time, still: time, wrong: time, start: time };
        told.clear();
        next = time;
      }
      counting = clock < 0;
      if (silent || clock < 0 || cart.lap > laps) return void (was = now);
      const started = clock > 3 * TICK_RATE;

      if (now.jolt > 0.2 && now.jolt > was.jolt + 0.08) {
        hits++;
        notice(hits > 2 ? 'bumps' : 'bump');
      }
      if (now.winded && !was.winded) {
        if (mama.slip()) lost();
        else notice('tired');
      }
      if (now.tilted && !was.tilted) notice('tilt');
      if (now.mud && !was.mud) notice(under === 'sand' || under === 'water' ? under : 'mud');
      else if (now.field && !was.field && !track.bank) notice('field');
      if (now.ate > was.ate) notice('ate');
      const along = place(track, cart).along;
      const missed = track.treats?.findIndex((treat, i) => Math.abs(aheadTo(track, treat, along) + 3) < 1 && cart.ate < cart.lap * track.treats!.length + i + 1 && !eaterOf(track.treats!, i, [...riders.values()].map((rider) => rider.cart))) ?? -1;
      if (missed >= 0 && missed !== passedBy) notice('missed');
      passedBy = missed;

      if (at !== was.at) since.place = time;
      const held = time - since.place;
      if (at !== rank && held > 0.7) {
        if (started) notice(at < rank ? 'pass' : 'passed');
        rank = at;
      }
      const behind = at === order.length - 1;
      if (started && clock < 6 * TICK_RATE && behind && held > 2) notice('slow');
      if (clock > 15 * TICK_RATE && held > 13 && order.length > 1 && (!at || behind)) notice(at ? 'last' : 'lead');
      if (Math.abs(cart.speed) > 0.6 || !started) since.still = time;
      if (time - since.still > 4) notice('still');
      if (!wrong) since.wrong = time;
      if (time - since.wrong > 1.2) notice('wrong');
      const home = track.length * laps - progress(track, cart);
      if (at && home < 110 && home > 40 && (race.heat.gap(order[at - 1], selfId) ?? Infinity) < 1.3 * TICK_RATE) notice('close');
      if (time > next + BORED) {
        const idle: Moment[] = held > 8 && !at ? ['lead', 'rare'] : held > 8 && behind ? ['last', 'rare'] : ['rare'];
        plan(() => mama.say(idle[Math.floor(Math.random() * idle.length)]) ?? mama.say('rare'));
        next = time;
      }
      was = now;
    },
    /** Call every frame. `resting` while a menu or the results are open, `paused` when that stops a race against the computer. */
    update(dt: number, resting: boolean, paused: boolean) {
      time += dt;
      if (paused && !stopped && !silent && Math.random() < 0.5) plan(() => mama.say('pause'), 0.5, 2);
      stopped ||= paused;
      if (!resting) since.start = time;
      else if (time - since.start > DOZING) {
        since.start = Infinity;
        plan(() => mama.say('idle'));
      }
      box.hidden = time >= until;
      const [first] = waiting;
      if (!first || time < first.from || time < until + 0.4) return;
      // He never talks into what is said on the road.
      if (!resting && !voices.silent()) {
        if (time > first.to) waiting.shift();
        return;
      }
      waiting.shift();
      const saying = first.saying();
      if (!saying) return;
      const { text, start, seconds, found } = saying;
      const length = seconds || reading(text);
      if (seconds) sound.announce(start, seconds);
      voices.wait(length);
      words.textContent = t(text);
      badge.hidden = !found;
      badge.textContent = t('নতুন খোঁচা! {n}/{all}', { n: found, all: mama.total });
      until = time + length + 0.5;
      next = until + (counting ? STARTING : PEACE[0] + Math.random() * (PEACE[1] - PEACE[0]));
      box.hidden = false;
    },
  };
}
