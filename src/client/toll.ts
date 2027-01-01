// What cost the player a race. For every trouble a shadow of the cart goes on as if it were not there, by the same rules and with the same
// hands; how far the shadow gets ahead is what the trouble cost. Tried against races that really went without it: the seconds are right, or a few too few.
import type { Prediction } from '../net/prediction.ts';
import { place } from '../sim/autopilot.ts';
import { stepCart, TICK_RATE, tuningOf, type CartInput, type CartState } from '../sim/cart.ts';
import { FEED, leftBy } from '../sim/fair.ts';
import { groundAt } from '../sim/river.ts';

/** How the results put it: so many times, for so many seconds. */
const WORDS = {
  tired: 'গরুর দম {n} বার শেষ, ওইখানেই প্রায় {s} সেকেন্ড গেছে!',
  idle: 'গরু ঠিকমতো ছোটেনি! হাট চেপে রাখলে প্রায় {s} সেকেন্ড বাঁচতো!',
  grass: '{n} আঁটি ঘাস ফেলে এসেছো, ওইখানেই প্রায় {s} সেকেন্ড গেছে!',
  earth: 'কাদায় আটকে প্রায় {s} সেকেন্ড গেছে!',
  sand: 'নরম বালিতে প্রায় {s} সেকেন্ড গেছে!',
  water: 'সাঁকো ছেড়ে পানিতে! ওইখানেই প্রায় {s} সেকেন্ড গেছে!',
  field: 'রাস্তার বাইরে গিয়ে প্রায় {s} সেকেন্ড গেছে!',
  tilt: 'বাঁকে গাড়ি কাত হয়ে প্রায় {s} সেকেন্ড গেছে!',
  knock: 'ধাক্কাধাক্কিতে প্রায় {s} সেকেন্ড গেছে!',
};
type Trouble = keyof typeof WORDS;

const TROT = { urge: false, throttle: 1 };
interface Shadow {
  /** Whether the trouble is there, by what a tick began and ended with. */
  on: (before: CartState, after: CartState, input: CartInput) => boolean;
  /** What is different for the shadow: its cart, and the hands while the trouble lasts. */
  cart?: Partial<CartState>;
  hands?: Partial<CartInput>;
}
const SHADOWS = {
  tired: { on: ({ winded }) => winded, cart: { winded: false }, hands: TROT },
  field: { on: ({ offRoad }) => offRoad, cart: { offRoad: false } },
  deep: { on: ({ mud }) => mud > 0.02, cart: { mud: 0 } },
  tilt: { on: ({ tilt }) => Math.abs(tilt) > 0.03, cart: { tilt: 0 } },
  // Carts push each other after they have moved, so the shadow feels nothing of it.
  knock: { on: (before, after) => after.jolt > before.jolt },
  // No trouble: this one never gallops, and is left behind by as much as the player's gallops are worth.
  trot: { on: ({ winded }, _, { urge }) => urge && !winded, hands: TROT },
} satisfies Record<string, Shadow>;
const NAMES = Object.keys(SHADOWS) as (keyof typeof SHADOWS)[];
/** A shadow this close to the speed of the cart is the cart again, in m/s. */
const CAUGHT = 0.05;
/** How much of a gallop is worth its full speed: the oxen take a while to get going. */
const WORTH = 0.8;

export function createToll() {
  /** How fast each shadow is, as long as it is not the cart again; and how many metres it has won or lost. */
  const speeds: Partial<Record<keyof typeof SHADOWS, number>> = {};
  const lost: Record<Trouble, number> = { tired: 0, idle: 0, grass: 0, earth: 0, sand: 0, water: 0, field: 0, tilt: 0, knock: 0 };
  let gained = 0;
  /** What the wheels were last stuck in. */
  let under: 'earth' | 'sand' | 'water' = 'earth';
  const times = { tired: 0, grass: 0 };
  let fed = 0;
  let passed = -1;

  return {
    /** Call once per tick, after everybody has moved. `input` is what the player's oxen were told. */
    note({ track, heat, self, riders }: Prediction, input: CartInput): void {
      const { previous, cart } = self!;
      if (heat.clock <= 0 || previous.lap > heat.laps) return;
      for (const name of NAMES) {
        const { on, cart: without, hands }: Shadow = SHADOWS[name];
        const now = on(previous, cart, input);
        if (!now && speeds[name] === undefined) continue;
        const shadow = { ...previous, ...without, speed: speeds[name] ?? previous.speed };
        stepCart(shadow, now ? { ...input, ...hands } : input, name === 'field' ? { ...track, wallDistance: Infinity } : track);
        const ahead = name === 'trot' ? Math.min(0, shadow.speed - cart.speed) : Math.max(0, shadow.speed - cart.speed);
        speeds[name] = now || Math.abs(ahead) > CAUGHT ? cart.speed + ahead : undefined;
        if (name === 'trot') gained -= ahead / TICK_RATE;
        else if (name === 'deep') {
          const { along, side } = place(track, previous);
          const ground = groundAt(track, along, side);
          if (now && ground !== 'planks') under = ground;
          lost[under] += ahead / TICK_RATE;
        } else lost[name] += ahead / TICK_RATE;
      }
      if (cart.winded && !previous.winded) times.tired++;
      if (cart.ate > previous.ate) fed++;
      const left = leftBy(cart, track, [...riders.values()].map((rider) => rider.cart));
      if (left >= 0 && left !== passed) {
        // To oxen that are not hungry it would have been of less use.
        const { gallopTime, gallopSpeed, trotSpeed } = tuningOf(cart);
        lost.grass += Math.min(FEED, 1 - cart.stamina) * gallopTime * (gallopSpeed - trotSpeed) * WORTH;
        times.grass++;
      }
      passed = left;
    },
    /** What cost the most, in words with what to fill in; null when nothing cost as much as a second. */
    worst({ track, heat, self, selfId }: Prediction): { text: string; about: { n: number; s: number } } | null {
      const time = (heat.finished.get(selfId) ?? heat.clock) / TICK_RATE;
      const { gallopTime, recoverTime, gallopSpeed, trotSpeed } = tuningOf(self!.cart);
      // All the breath there was, if none of it is left at the end, and what long gallops make of it.
      const most = (1 + time / recoverTime + fed * FEED) / (1 / gallopTime + 1 / recoverTime);
      const costs = { ...lost, idle: Math.max(0, most * (gallopSpeed - trotSpeed) * WORTH - gained) };
      const [what, metres] = (Object.entries(costs) as [Trouble, number][]).reduce((worst, other) => (other[1] > worst[1] ? other : worst));
      // At the pace there would have been without it.
      const s = Math.round((metres * time) / (track.length * heat.laps + metres));
      return s < 1 ? null : { text: WORDS[what], about: { n: what === 'grass' ? times.grass : times.tired, s } };
    },
  };
}
