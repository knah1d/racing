// Short noises that are worked out instead of recorded: a hoof on dry earth, planks that rattle, and the breath of an ox.
// Each is a list of samples between about -1 and 1, so that they can be listened to and tested without a browser.

const TAU = Math.PI * 2;

const fill = (rate: number, seconds: number, at: (t: number) => number) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => at(i / rate));

/** Lets a band of tones through: what is left of a noise that comes out of a nose, or off a stone. */
function band(rate: number, sharpness: number) {
  let [low, middle] = [0, 0];
  return (value: number, pitch: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(pitch, rate / 7)) / rate);
    low += f * middle;
    middle += f * (value - low - middle / sharpness);
    return middle / sharpness;
  };
}
const noise = (random: () => number) => random() * 2 - 1;

/** A heavy hoof: the ground gives a short thump, not too low for the small speaker of a phone, and some grit flies. */
export function hoofbeat(rate: number, random: () => number): Float32Array {
  const [deep, grit, earth] = [92 + random() * 22, band(rate, 1.1), band(rate, 1.4)];
  const hard = 0.8 + random() * 0.6;
  return fill(rate, 0.2, (t) => {
    const thump = Math.sin(TAU * (deep * t + (170 * (1 - Math.exp(-t * 48))) / 48)) * Math.exp(-t * 27) * (1 - Math.exp(-t * 1400));
    const air = noise(random);
    return thump * 0.62 + earth(air, 430) * Math.exp(-t * 42) * 1.5 * hard + grit(air, 1700 - 5000 * t) * Math.exp(-t * 75) * hard;
  });
}

/** A cart that has hit something: a thud, one knock of wood, and then every plank and pole that is only tied. */
export function rattle(rate: number, random: () => number): Float32Array {
  const knocks = Array.from({ length: 7 }, (_, i) => ({
    at: i && 0.018 + i * 0.031 + random() * 0.026,
    loud: (i ? 0.62 : 1) * Math.exp(-i * 0.42) * (0.6 + random() * 0.4),
    tones: [205, 432, 770, 1290].map((pitch, k) => ({ pitch: pitch * (0.86 + random() * 0.3), fade: 28 + k * 15, share: [0.3, 0.36, 0.3, 0.17][k] })),
  }));
  const dry = band(rate, 0.9);
  const deep = 74 + random() * 16;
  return fill(rate, 0.42, (t) => {
    let sum = Math.sin(TAU * (deep * t + (130 * (1 - Math.exp(-t * 40))) / 40)) * Math.exp(-t * 20) * 0.75;
    for (const { at, loud, tones } of knocks) {
      const since = t - at;
      // After that nothing of it is left to be heard.
      if (since < 0 || since > 0.16) continue;
      for (const { pitch, fade, share } of tones) sum += Math.sin(TAU * pitch * since) * Math.exp(-since * fade) * share * loud;
      sum += dry(noise(random), 1900) * Math.exp(-since * 160) * 0.5 * loud;
    }
    return sum * 0.95;
  });
}

/** Air through big nostrils. Out is lower and longer than in. */
export function huff(rate: number, random: () => number, out: boolean): Float32Array {
  const seconds = out ? 0.3 : 0.24;
  const [nose, throat] = [band(rate, 1.6), band(rate, 1.2)];
  const flutter = 21 + random() * 8;
  return fill(rate, seconds, (t) => {
    const share = t / seconds;
    const swell = Math.sin(Math.PI * share ** (out ? 0.55 : 1.3)) ** 1.5;
    const air = noise(random);
    const wet = out ? 1 + 0.4 * Math.sin(TAU * flutter * t) : 1;
    return (nose(air, (out ? 760 : 1250) - 320 * share) * 0.8 + throat(air, out ? 330 : 520) * 0.7) * swell * wet;
  });
}
