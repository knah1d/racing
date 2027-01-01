// What the drivers shout, and when. Every line is heard and also shown, since many play without sound.
import * as THREE from 'three';
import { GARLAND, POT } from '../net/attire.ts';
import type { Prediction } from '../net/prediction.ts';
import type { CartInput, CartState } from '../sim/cart.ts';
import type { Shown } from './cartModel.ts';
import { el } from './input.ts';
import type { createSound } from './sound.ts';
import { t } from './text.ts';
import lines from './voices.json';

type Clip = [text: string, start: number, seconds: number];
const spoken = Object.values(lines.me).flat() as Clip[];
/** The driver's lines. On the river some of them fit other moments. */
const MINE = {
  ...(lines.me as unknown as Record<keyof (typeof lines)['me'], Clip[]>),
  water: spoken.filter(([text]) => text === 'আমার লুঙ্গি শেষ!' || text === 'ওরে বাবা রে!'),
  sand: spoken.filter(([text]) => text === 'চল রে বাপ, চল!'),
};
type Event = keyof typeof MINE;
/** Which oxen can be called by their names, for each of the TEAMS. Only those that are there are spoken to. */
const CALLED = [['ধলা', 'লালু'], ['তুফান', 'লালু'], ['তুফান', 'ঝড়']];
const ALL = [...new Set(CALLED.flat())];
const SPOKEN = CALLED.map((here) => Object.fromEntries(
  Object.entries(MINE).map(([event, clips]) => [event, clips.filter(([text]) => ALL.every((ox) => here.includes(ox) || !text.includes(ox)))]),
) as Record<Event, Clip[]>);

/** Who speaks for the others, by the slot of their cart. */
const CAST = ['kalu', 'jomidar', 'rahim'] as const;

/** Which events may cut off which: the higher number wins. And how long before the same kind comes again, in seconds. */
const MANNERS: Record<Event, readonly [weight: number, rest: number]> = {
  fresh: [10, 0],
  win: [9, 0], lose: [9, 0], middle: [9, 0],
  last: [6, 0],
  start: [6, 0],
  garland: [6, 0], pot: [6, 0],
  bump: [5, 5], bumped: [5, 5],
  tired: [5, 6], mud: [5, 7], water: [5, 7], sand: [3, 14], tilt: [5, 9],
  left: [4, 7], right: [4, 7], stop: [4, 6],
  pass: [3, 9], passed: [3, 9], field: [3, 12],
  haat: [2, 2.4],
};
/** How hard a rein is pulled, 0..1, and for how long in seconds, before the driver says so. */
const PULL = 0.5;
const PULLING = 0.12;
/** The other way may be called sooner than the same way again. */
const OTHER_WAY = 2.2;
/** Friends and rivals are heard within this many metres. */
const EARSHOT = 24;
/** Where the words of somebody beside the road hang, in metres above the ground. */
const OVERHEAD = 2.3;
/** A new place counts once it has been held this long, so two carts side by side do not quarrel all the way. */
const SETTLED = 0.7;

/** A speech bubble that follows somebody's head. */
function createBubble(id: string) {
  const bubble = el(id);
  const at = new THREE.Vector3();
  let left = 0;
  /** How far it may go to either side without leaving the screen, in pixels. */
  let [from, to] = [0, 0];
  return {
    say(text: string, seconds: number, toLeft: boolean) {
      bubble.textContent = t(text);
      bubble.classList.toggle('to-left', toLeft);
      left = seconds;
      bubble.hidden = false;
      const room = bubble.offsetWidth + Math.abs(parseFloat(getComputedStyle(bubble).marginLeft)) + 8;
      [from, to] = toLeft ? [room, innerWidth] : [0, innerWidth - room];
    },
    hush: () => (left = 0),
    follow(head: ((out: THREE.Vector3) => THREE.Vector3) | undefined, camera: THREE.Camera, dt: number) {
      left -= dt;
      // Only in the film is the camera so close that a head reaches out of the picture.
      const seen = left > 0 && head && head(at).project(camera).z < 1 && Math.abs(at.x) < 0.95 && at.y > -1 && at.y < 2.5;
      bubble.hidden = !seen;
      if (seen) bubble.style.translate = `${Math.min(to, Math.max(from, ((at.x + 1) / 2) * innerWidth))}px ${((1 - Math.min(at.y, 0.58)) / 2) * innerHeight}px`;
    },
  };
}

export function createVoices(sound: ReturnType<typeof createSound>) {
  const [mine, theirs] = [createBubble('says'), createBubble('they-say')];
  let round: Prediction['heat'] | null = null;
  let time = 0;
  /** Until when somebody is speaking, and how much it matters. */
  let busy = 0;
  let weight = 0;
  /** Whose bubble it is: the driver of a cart, or a place beside the road. */
  let speaker = '';
  let stand: { x: number; z: number } | null = null;
  let place = 0;
  let newPlace = 0;
  let placeSince = 0;
  let pull = 0;
  /** Which of the TEAMS the driver is talking to. */
  let team = 0;
  let calledWay: 'left' | 'right' | '' = '';
  let was: { winded: boolean; muddy: boolean; tilted: boolean; field: boolean; lap: number; jolt: number; urge: boolean; braking: boolean; done: boolean };
  const said = new Map<string, number>();
  const last = new Map<Clip[], Clip>();

  /** Takes the words down. */
  function hush() {
    mine.hush();
    theirs.hush();
  }

  /** Any of the lines, but not the one from last time. */
  function pick(clips: Clip[]): Clip {
    const fresh = clips.filter((clip) => clips.length === 1 || clip !== last.get(clips));
    const clip = fresh[Math.floor(Math.random() * fresh.length)];
    last.set(clips, clip);
    return clip;
  }

  function say(event: Event, toLeft = Math.random() < 0.5): boolean {
    const [matters, rest] = MANNERS[event];
    if (time < busy && matters < weight) return false;
    if (time - (said.get(event) ?? -Infinity) < rest) return false;
    said.set(event, time);
    const [text, start, seconds] = pick(SPOKEN[team][event]);
    // Over the noise of the crowd.
    if (seconds) sound.speak(start, seconds, null, event === 'win' ? 1.5 : 1);
    mine.say(text, Math.max(1.3, seconds + 0.2), toLeft);
    [busy, weight, speaker, stand] = [time + seconds, matters, '', null];
    return true;
  }

  /** Others only speak into silence. */
  function answer(race: Prediction, id: string, event: 'haat' | 'pass' | 'passed' | 'bumped' | 'pot', carts: ReadonlyMap<string, CartState>): void {
    const rider = race.riders.get(id);
    const [cart, own] = [carts.get(id), carts.get(race.selfId)];
    if (!rider || !cart || !own || time < busy + 0.25) return;
    if (time - (said.get(`${id} ${event}`) ?? -Infinity) < 11 || Math.hypot(cart.x - own.x, cart.z - own.z) > EARSHOT) return;
    // Uncle Rahim is too kind to laugh at a pot.
    const clips = (lines[CAST[rider.slot % CAST.length]] as Partial<Record<typeof event, unknown>>)[event] as Clip[] | undefined;
    if (!clips) return;
    said.set(`${id} ${event}`, time);
    const [text, start, seconds] = pick(clips);
    sound.speak(start, seconds, cart);
    theirs.say(text, Math.max(1.3, seconds + 0.2), Math.random() < 0.5);
    [busy, weight, speaker, stand] = [time + seconds, 1, id, null];
  }

  /** Whoever drove into the other gets shouted at, or shouts first. */
  function quarrel(race: Prediction, carts: ReadonlyMap<string, CartState>): void {
    const own = carts.get(race.selfId)!;
    const away = (cart: CartState) => Math.hypot(cart.x - own.x, cart.z - own.z);
    const [near] = [...carts].filter(([id]) => id !== race.selfId).sort(([, a], [, b]) => away(a) - away(b));
    if (!near) return;
    const [id, other] = near;
    const towards = (from: CartState, to: CartState) => (Math.sin(from.heading) * (to.x - from.x) + Math.cos(from.heading) * (to.z - from.z)) * from.speed;
    if (towards(own, other) < towards(other, own)) say('bumped');
    else if (Math.random() < 0.5) say('bump');
    else answer(race, id, 'bumped', carts);
  }

  return {
    /** For a flying start. */
    cheer: () => say('start'),
    /** Nobody on the road is speaking. */
    silent: () => time > busy + 0.3,
    /** Somebody is speaking on the mike: nobody else's words stay up, and only the end of the race is worth shouting over that. */
    wait(seconds: number) {
      hush();
      [busy, weight, speaker, stand] = [time + seconds, 8, '', null];
    },
    /** Somebody who stands beside the road shouts something. */
    hail(text: string, start: number, seconds: number, from: { x: number; z: number }) {
      sound.speak(start, seconds, from, 1.35, 'fans');
      theirs.say(text, Math.max(1.6, seconds + 0.3), Math.random() < 0.5);
      [busy, weight, speaker, stand] = [time + seconds, 1, '', from];
    },
    /** What the driver says in the film before a race. `over` lets the mike go on talking. */
    quip(text: string, start: number, seconds: number, over = false) {
      sound.speak(start, seconds, null, 1.2, 'fans', over);
      mine.say(text, seconds + 0.25, false);
    },
    /** What a rival has to say after a race, when he has won it or has been beaten at last; and when it was for an ox, whether he keeps it, gives it away, takes it back or pays for having tried. */
    retort: (slot: number, event: 'won' | 'passed' | 'keeps' | 'gives' | 'takes' | 'pays') => pick((lines[CAST[slot]] as unknown as Record<typeof event, Clip[]>)[event]),
    /** Lets him say it, close to the camera. */
    sneer(id: string, name: string, [text, start, seconds]: Clip, lasts: number) {
      if (seconds) sound.speak(start, seconds, null, 1.2);
      theirs.say(`${name}: ${t(text)}`, lasts + 0.3, false);
      [busy, weight, speaker, stand] = [Math.max(busy, time + lasts), 8, id, null];
    },
    /** For something new to wear. */
    boast: () => say('fresh'),
    /** Call once per frame while the race goes on. `input` is what the player does with their own hands, `prize` what the last race left them with. */
    update(race: Prediction, carts: ReadonlyMap<string, Shown>, input: CartInput, prize: number, dt: number) {
      const { heat, self, selfId } = race;
      if (!self) return;
      const { cart } = self;
      team = carts.get(selfId)?.team ?? 0;
      const under = carts.get(selfId)?.on;
      const now = {
        winded: cart.winded, muddy: cart.mud > 0.35, tilted: Math.abs(cart.tilt) > 0.55, field: cart.offRoad,
        lap: cart.lap, jolt: cart.jolt, urge: input.urge, braking: input.brake > 0, done: heat.finished.has(selfId),
      };
      const order = heat.order();
      const at = order.indexOf(selfId);
      if (heat !== round) {
        round = heat;
        [was, place, newPlace, calledWay] = [now, at, at, ''];
        said.clear();
        // Whatever was shouted about the last race is over.
        busy = 0;
        if (race.running && !heat.started && prize) say(prize === GARLAND ? 'garland' : 'pot');
      }
      if (at !== newPlace) [newPlace, placeSince] = [at, time];

      if (now.done) {
        if (!was.done) say(at === 0 ? 'win' : at === order.length - 1 ? 'lose' : 'middle');
      } else if (race.running) {
        // The rarest first, as only one of these is heard.
        if (now.lap === heat.laps && now.lap > was.lap && heat.laps > 1) say('last');
        if (now.winded && !was.winded) say('tired');
        if (now.jolt > 0.2 && now.jolt > was.jolt + 0.08) quarrel(race, carts);
        if (now.muddy && !was.muddy) say(under === 'sand' || under === 'water' ? under : 'mud');
        if (now.tilted && !was.tilted) say('tilt');
        if (now.field && !was.field && !race.track.bank) say('field');
        if (at !== place && time - placeSince > SETTLED && heat.clock > 180) {
          const [event, back] = at < place ? (['pass', 'passed'] as const) : (['passed', 'pass'] as const);
          // Either the driver has something to say about it, or the other one does.
          const other = order[at < place ? at + 1 : at - 1];
          if (Math.random() < 0.55) say(event);
          else answer(race, other, back, carts);
          place = at;
        } else if (at === newPlace && time - placeSince > SETTLED) place = at;
        if (now.braking && !was.braking && cart.speed > 5) say('stop');

        pull = Math.abs(input.steer) > PULL ? pull + dt : 0;
        if (pull > PULLING && cart.speed > 1) {
          const way = input.steer < 0 ? 'left' : 'right';
          const since = time - Math.max(said.get('left') ?? -Infinity, said.get('right') ?? -Infinity);
          if (way !== calledWay ? since > OTHER_WAY : true) {
            if (way !== calledWay) said.delete(way);
            if (say(way, way === 'left')) calledWay = way;
          }
        }
        // Whoever sees the pot has to say something about it, once.
        if (prize === POT && heat.clock > 180) {
          for (const id of race.riders.keys()) if (id !== selfId && !said.has(`${id} pot`) && Math.random() < dt * 0.3) answer(race, id, 'pot', carts);
        }
        if (now.urge && !was.urge && !cart.winded) say('haat');
        for (const [id, rider] of race.riders) if (id !== selfId && rider.input.urge && !rider.cart.winded && Math.random() < dt * 0.12) answer(race, id, 'haat', carts);
      }
      was = now;
    },
    /** Call every frame. Keeps the bubbles above the heads. `head` gives the place above somebody's head. */
    draw(selfId: string, head: (id: string) => ((out: THREE.Vector3) => THREE.Vector3) | undefined, camera: THREE.Camera, dt: number) {
      time += dt;
      mine.follow(head(selfId), camera, dt);
      theirs.follow(stand ? (out) => out.set(stand!.x, OVERHEAD, stand!.z) : speaker ? head(speaker) : undefined, camera, dt);
    },
    /** For the menu and the results, which cover the road. */
    hush,
    /** Cuts off whoever is speaking, in the middle of a word. */
    cut() {
      hush();
      sound.hush();
      busy = 0;
    },
  };
}
