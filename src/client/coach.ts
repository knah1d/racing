import { place } from '../sim/autopilot.ts';
import { TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import { FORD, WIND } from '../sim/river.ts';
import type { Track } from '../sim/track.ts';
import { shelf } from './challenge.ts';
import { el, usingArrows, usingTouch } from './input.ts';
import { t } from './text.ts';

/** What is different on the river bank. Each is said once, when it matters, for a few seconds. */
const RIVER: readonly { text: string; when: (cart: CartState, along: number) => boolean }[] = [
  { text: 'গাঢ় বালি শক্ত, সাদা বালিতে চাকা ডোবে!', when: ({ mud }, along) => mud > 0.4 && Math.abs(along - FORD.along) > 20 },
  { text: 'উল্টা হাওয়া! অন্য গাড়ির পেছনে লুকাও', when: ({ heading }) => Math.cos(heading - WIND) < -0.85 },
  { text: 'সাঁকো সরু, মাঝখান দিয়ে চলো!', when: (_, along) => along > FORD.along - 85 && along < FORD.along },
];
const SAYING = 4.5 * TICK_RATE;

/** Shows how to drive during the first race, one thing at a time, each until it is done. */
export function createCoach() {
  const bubble = el('coach');
  let lesson = localStorage.getItem('taught') ? 3 : 0;
  let practised = 0;
  let waited = 0;
  /** Which of the RIVER lessons were heard, as a row of digits; the one being told, and for how long. */
  let heard = localStorage.getItem(shelf('taught', 1)) ?? '';
  let telling = -1;
  let told = 0;

  function aboutRiver(cart: CartState, track: Track): string {
    if (telling < 0) {
      if (heard.length === RIVER.length) return '';
      const { along } = place(track, cart);
      telling = RIVER.findIndex(({ when }, i) => !heard.includes(String(i)) && when(cart, along));
      told = 0;
    }
    if (telling < 0) return '';
    const { text } = RIVER[telling];
    if (++told > SAYING) {
      localStorage.setItem(shelf('taught', 1), (heard += telling));
      telling = -1;
    }
    return text;
  }

  const next = () => {
    lesson++;
    practised = waited = 0;
    if (lesson === 3) localStorage.setItem('taught', 'yes');
  };

  return {
    /** Call once per tick of driving. `clock` is that of the race: below zero before the start. */
    tick(cart: CartState, input: CartInput, clock: number, track: Track) {
      let text = '';
      if (lesson === 0) {
        text = !usingTouch() ? 'A আর D চেপে গাড়ি ঘোরাও, W চাপলে চলবে' : usingArrows() ? 'তীর চেপে গাড়ি ঘোরাও' : 'লাগাম ডানে-বামে টেনে গাড়ি ঘোরাও';
        if (Math.abs(input.steer) > 0.25) practised++;
        // Nobody should race on without hearing about the gallop.
        if (clock > 0 && (practised > TICK_RATE / 2 || clock > 6 * TICK_RATE)) next();
      } else if (lesson === 1) {
        text = 'চেপে ধরো, গরু ছুটবে!';
        if (input.urge && ++practised > TICK_RATE) next();
      } else if (lesson === 2) {
        // Only when it matters: while they are running out of breath.
        if (cart.stamina < 0.3 && input.urge) {
          text = 'এবার ছাড়ো, গরু দম নিক';
          practised++;
        } else if (practised) next();
      } else if (lesson === 3) {
        // The last one waits for the first time a wheel leaves the ground.
        if (Math.abs(cart.tilt) > 0.35) practised++;
        if (practised) text = 'বাঁকে আস্তে, নইলে গাড়ি উল্টাবে!';
        if (practised && ++waited > 3 * TICK_RATE) next();
      }
      if (!text && lesson >= 3 && track.bank && clock > 0) text = aboutRiver(cart, track);
      bubble.hidden = !text;
      if (text && bubble.textContent !== t(text)) bubble.textContent = t(text);
      bubble.className = lesson === 1 || lesson === 2 ? 'gallop' : 'steer';
    },
  };
}
