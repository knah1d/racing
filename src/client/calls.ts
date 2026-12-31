// The names the village knows how to call: ফুলি and মাইক মামা have each been recorded with these.
// Whoever is called anything else is cheered on without the name, as nothing sounds worse than a machine guessing at it.
import { sound } from '../net/names.ts';
import known from './names.json';
import { language } from './text.ts';

/** Where something is in a recording, in seconds; 0 seconds for what is not there yet. */
type Clip = readonly [start: number, seconds: number];
/** How ফুলি calls a name, long and quick, and how মামা announces it. */
export interface Call {
  /** Which name it is: its recording has the same name. */
  key: string;
  fuli: Clip;
  quick: Clip;
  mama: Clip;
}
type Key = keyof typeof known;
const calls = known as unknown as Record<Key, Omit<Call, 'key'> & { bn: string; also: string[] }>;
const keys = Object.keys(calls) as Key[];

const byEar = new Map(keys.flatMap((key) => [key, calls[key].bn, ...calls[key].also].map((way) => [sound(way), key] as const)));

/** The recording of a name, whichever way it is written: of all of it, or else of the first word in it that the village knows. */
export function callOf(name: string): Call | null {
  const key = [name, ...name.split(/[^\p{L}\p{M}]+/u)].map((part) => byEar.get(sound(part))).find((found) => found);
  return key ? { key, ...calls[key] } : null;
}

/** A few of them, for somebody who cannot think of a name. */
export function knownNames(count: number): string[] {
  const left = [...keys];
  return Array.from({ length: Math.min(count, left.length) }, () => {
    const [key] = left.splice(Math.floor(Math.random() * left.length), 1);
    return language === 'bn' ? calls[key].bn : key[0].toUpperCase() + key.slice(1);
  });
}
