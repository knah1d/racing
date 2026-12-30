import { TICK_RATE, type CartInput, type CartState } from '../sim/cart.ts';
import { el, usingArrows, usingTouch } from './input.ts';
import { t } from './text.ts';

/** Shows how to drive during the first race, one thing at a time, each until it is done. */
export function createCoach() {
  const bubble = el('coach');
  let lesson = localStorage.getItem('taught') ? 3 : 0;
  let practised = 0;
  let waited = 0;

  const next = () => {
    lesson++;
    practised = waited = 0;
    if (lesson === 3) localStorage.setItem('taught', 'yes');
  };

  return {
    /** Call once per tick of driving. `clock` is that of the race: below zero before the start. */
    tick(cart: CartState, input: CartInput, clock: number) {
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
      bubble.hidden = !text;
      if (text && bubble.textContent !== t(text)) bubble.textContent = t(text);
      bubble.className = lesson === 1 || lesson === 2 ? 'gallop' : 'steer';
    },
  };
}
