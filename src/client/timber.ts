// Short noises that are worked out instead of recorded: the breath of an ox.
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
