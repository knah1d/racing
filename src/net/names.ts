// The name a driver goes by. It is on the back of their cart, in every list and in what people shout,
// so the page and the server judge it by the same rules.
import { CHARACTERS } from '../sim/rivals.ts';
import { cleanName } from './protocol.ts';

/** Bangla letters that sound the same to whoever shouts them. */
const SOUNDS: Record<string, string> = { 'ী': 'ি', 'ঈ': 'ই', 'ূ': 'ু', 'ঊ': 'উ', 'ণ': 'ন', 'শ': 'স', 'ষ': 'স', 'য': 'জ', 'ৎ': 'ত' };
const LOOKALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

/** What a name sounds like: the same for every way to write it. Signs, digits and doubled letters say nothing. */
export const sound = (name: string) => name.normalize('NFKC').toLowerCase()
  // The dot is a sign of its own here: with it, two of the letters are an r.
  .replace(/[\u09a1\u09a2]\u09bc/g, 'র')
  .replace(/[ীঈূঊণশষযৎ]/g, (letter) => SOUNDS[letter])
  .replace(/[^\p{L}\p{M}]/gu, '')
  .replace(/(.)(?:্?\1)+/gu, '$1');

/** Not on a cart in front of the whole village. The first are found inside other words too, the others only on their own, as they also hide in good names. */
const ANYWHERE = ['চুদ', 'চোদ', 'খানকি', 'বেশ্যা', 'হারামজাদা', 'ভোদা', 'লেওড়া', 'ল্যাওড়া', 'গান্ডু', 'গাণ্ডু', 'চুতিয়া', 'চুতমারানি', 'রেন্ডি', 'শুয়োরের', 'কুত্তার', 'জারজ', 'fuck', 'bitch', 'pussy', 'whore', 'nigger', 'nigga', 'porn', 'choda', 'chodna', 'chudi', 'chudan', 'khanki', 'haramjada', 'madarchod', 'banchod', 'bainchod', 'lewra', 'gandu', 'chutiya', 'chutmarani', 'asshole', 'motherf'].map(sound);
const ALONE = ['বাল', 'মাগি', 'ধোন', 'গুদ', 'নুনু', 'পোঁদ', 'পাছা', 'bal', 'magi', 'dhon', 'dick', 'cock', 'cunt', 'shit', 'slut', 'sex', 'sexy', 'rape', 'rapist', 'nunu', 'voda', 'gud'].map(sound);

export function isRude(name: string): boolean {
  const words = name.split(/[^\p{L}\p{M}\p{N}]+/u).flatMap((word) => [sound(word), sound(word.replace(/[013457]/g, (digit) => LOOKALIKES[digit]))]);
  // Written with gaps or signs between the letters it is still the same word.
  const whole = [sound(name), sound(name.replace(/[013457]/g, (digit) => LOOKALIKES[digit]))];
  return ANYWHERE.some((rude) => whole.some((all) => all.includes(rude))) || [...words, ...whole].some((word) => ALONE.includes(word));
}

/** The digits of a name, whichever keyboard they come from. */
const number = (name: string) => name.replace(/[০-৯]/g, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit))).replace(/[^0-9]/g, '');
const same = (one: string, other: string) => sound(one) === sound(other) && number(one) === number(other);

export type Trouble = 'none' | 'rude' | 'taken';
/** What is wrong with a name, or '' when it can go on the cart. `taken` are the names of the others on the road. */
export function troubleWith(raw: string, taken: readonly string[] = []): Trouble | '' {
  const name = cleanName(raw);
  if (!name) return 'none';
  if (isRude(name)) return 'rude';
  return taken.some((other) => same(other, name)) ? 'taken' : '';
}

/** The computer's drivers keep their names, in either language: nobody else in their race is called the same. */
export const DRIVERS: readonly string[] = [...CHARACTERS.map(({ name }) => name), 'Kalu', 'Jomidar', 'The Jomidar', 'Rahim Chacha', 'Uncle Rahim'];

/** The name to race under in a room, where two friends may have chosen the same: the later one gets a number. Empty when it is not fit to show. */
export function nameAmong(raw: unknown, others: readonly string[]): string {
  const name = cleanName(raw);
  if (!name || isRude(name)) return '';
  if (!others.some((other) => same(other, name))) return name;
  const written = /[\u0980-\u09ff]/.test(name) ? (n: number) => String(n).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[+digit]) : String;
  for (let n = 2; ; n++) {
    const numbered = `${name.replace(/[ 0-9০-৯]+$/, '') || name} ${written(n)}`;
    if (!others.some((other) => same(other, numbered))) return numbered;
  }
}
