import { place } from '../sim/autopilot.ts';
import { TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import { aheadTo } from '../sim/fair.ts';
import { FORD, WIND } from '../sim/river.ts';
import type { Track } from '../sim/track.ts';
import { shelf } from './challenge.ts';
import { el, usingArrows, usingAuto, usingTouch } from './input.ts';
import { t } from './text.ts';

/** What is different on a road. Each is said once, when it matters, for a few seconds. */
type Lessons = readonly { text: string; when: (cart: CartState, along: number, track: Track) => boolean }[];
const RIVER: Lessons = [
  { text: 'গাঢ় বালি শক্ত, সাদা বালিতে চাকা ডোবে!', when: ({ mud }, along) => mud > 0.4 && Math.abs(along - FORD.along) > 20 },
  { text: 'উল্টা হাওয়া! অন্য গাড়ির পেছনে লুকাও', when: ({ heading }) => Math.cos(heading - WIND) < -0.85 },
  { text: 'সাঁকো সরু, মাঝখান দিয়ে চলো!', when: (_, along) => along > FORD.along - 85 && along < FORD.along },
];
const FAIR: Lessons = [
  { text: 'সামনে ঘাস! ওই পাশ ঘেঁষে যাও', when: ({ ate }, along, track) => !ate && track.treats!.some((treat) => aheadTo(track, treat, along) > 15 && aheadTo(track, treat, along) < 32) },
  { text: 'গরু খেয়েছে, দম বেড়েছে! এবার হাট!', when: ({ chew }) => chew > 0 },
  { text: 'রাস্তা সরু, বাঁকের আগে হাট ছাড়ো!', when: ({ speed }, along, { samples, spacing }) => speed > 9 && samples[Math.round((along + 16) / spacing) % samples.length].curvature > 0.05 },
];
const SAYING = 4.5 * TICK_RATE;
/** How often the oxen have to be let go before they are out of breath, until nobody needs to be told any more. */
const ENOUGH = 3;

/** Shows how to drive during the first race, one thing at a time, each until it is done. */
export function createCoach() {
  const bubble = el('coach');
  let lesson = localStorage.getItem('taught') ? 2 : 0;
  let practised = 0;
  let waited = 0;
  /** How often the player has let go in time, and whether they are being told to. */
  let spared = Number(localStorage.getItem('spared'));
  let warned = false;
  /** The road whose lessons are given now, which of them were heard, as a row of digits; the one being told, and for how long. */
  let road = 0;
  let heard = '';
  let telling = -1;
  let told = 0;

  /** Only when it matters: from the moment they run out of breath until the player really lets go. In every race, until that was often enough in time. */
  function aboutBreath({ stamina, winded }: CartState, { urge }: CartInput): string {
    const low = winded || stamina < 0.3;
    if (warned && !urge && low && !winded) localStorage.setItem('spared', String(++spared));
    // Who holds on gets out of breath again and again.
    warned = urge && spared < ENOUGH && (low || warned);
    return warned ? 'এবার ছাড়ো, গরু দম নিক' : '';
  }

  function aboutRoad(cart: CartState, track: Track): string {
    const lessons = track.bank ? RIVER : track.treats ? FAIR : [];
    if (track.road !== road) {
      road = track.road;
      heard = localStorage.getItem(shelf('taught', road)) ?? '';
      telling = -1;
    }
    if (telling < 0) {
      if (heard.length >= lessons.length) return '';
      const { along } = place(track, cart);
      telling = lessons.findIndex(({ when }, i) => !heard.includes(String(i)) && when(cart, along, track));
      told = 0;
    }
    if (telling < 0) return '';
    const { text } = lessons[telling];
    if (++told > SAYING) {
      localStorage.setItem(shelf('taught', road), (heard += telling));
      telling = -1;
    }
    return text;
  }

  const next = () => {
    lesson++;
    practised = waited = 0;
    if (lesson === 2) localStorage.setItem('taught', 'yes');
  };

  return {
    /** Call once per tick of driving. `clock` is that of the race: below zero before the start. */
    tick(cart: CartState, input: CartInput, clock: number, track: Track) {
      let text = '';
      if (lesson === 0) {
        text = !usingTouch() ? (usingAuto() ? 'A আর D চেপে গাড়ি ঘোরাও' : 'A আর D চেপে গাড়ি ঘোরাও, W চাপলে চলবে') : usingArrows() ? 'তীর চেপে গাড়ি ঘোরাও' : 'লাগাম ডানে-বামে টেনে গাড়ি ঘোরাও';
        if (Math.abs(input.steer) > 0.25) practised++;
        // Nobody should race on without hearing about the gallop.
        if (clock > 0 && (practised > TICK_RATE / 2 || clock > 6 * TICK_RATE)) next();
      } else if (lesson === 1) {
        text = 'চেপে ধরো, গরু ছুটবে!';
        if (input.urge && ++practised > TICK_RATE) next();
      } else text = aboutBreath(cart, input);
      if (!text && lesson === 2) {
        // The last one waits for the first time a wheel leaves the ground.
        if (Math.abs(cart.tilt) > 0.35) practised++;
        if (practised) text = 'বাঁকে আস্তে, নইলে গাড়ি উল্টাবে!';
        if (practised && ++waited > 3 * TICK_RATE) next();
      }
      if (!text && lesson >= 2 && track.road && clock > 0) text = aboutRoad(cart, track);
      bubble.hidden = !text;
      if (text && bubble.textContent !== t(text)) bubble.textContent = t(text);
      bubble.className = lesson === 1 || warned ? 'gallop' : 'steer';
    },
    /** Before a race: nothing said in the last one is left hanging. */
    hush() {
      bubble.hidden = true;
      warned = false;
    },
  };
}
