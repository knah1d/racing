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

/** What is offered to somebody who cannot think of a name, in Bangla and in English letters: men, and every one of them a joke. The village knows a word of each. */
const OFFERS = [
  ['ব্রেকফেল বাবু', 'Brakefail Babu'], ['ব্যাকগিয়ার বাবুল', 'Backgear Babul'], ['পাংচার পারভেজ', 'Pancher Parvez'], ['কচ্ছপ রাজু', 'Kochchop Raju'],
  ['শামুক সোহেল', 'Shamuk Sohel'], ['উড়ন্ত মফিজ', 'Uronto Mofiz'], ['জ্যামে জব্বার', 'Jam Jabbar'], ['লোডশেডিং লাবু', 'Loadshed Labu'],
  ['লুঙ্গি লিটন', 'Lungi Liton'], ['কিপটা কাশেম', 'Kipta Kashem'], ['ফাঁকিবাজ ফজলু', 'Fakibaj Fazlu'], ['চাপাবাজ জুয়েল', 'Chapabaj Jewel'],
  ['গুলবাজ গফুর', 'Gulbaj Gofur'], ['কুফা কুদ্দুস', 'Kufa Kuddus'], ['আজাইরা আবুল', 'Ajaira Abul'], ['কামচোর কলিম', 'Kamchor Kalim'],
  ['ঘরজামাই জামাল', 'Jamai Jamal'], ['বকবক বক্কর', 'Bokbok Bokkor'], ['সিঙ্গেল মজনু', 'Single Mojnu'], ['মাতবর মকবুল', 'Matbor Mokbul'],
  ['গরম মোকলেস', 'Gorom Mokles'], ['হুজুগে হাবিব', 'Hujuge Habib'], ['সেলফি সেলিম', 'Selfie Selim'], ['রাসেল ভাইপার', 'Rasel Viper'],
  ['মিসকল মিলন', 'Miscall Milon'], ['ঘাড়ত্যাড়া রিপন', 'Ghartera Ripon'], ['তেলবাজ তুষার', 'Telbaj Tushar'], ['টিউবলাইট টিটু', 'Tubelight Titu'],
  ['নেট নাই নাঈম', 'Net Nai Naim'], ['কনফিউজড করিম', 'Confused Karim'], ['মাগনা মানিক', 'Magna Manik'], ['খামোখা খোকন', 'Khamoka Khokon'],
  ['ফেল্টু ফাহিম', 'Feltu Fahim'], ['সবজান্তা সবুজ', 'Sobjanta Sobuj'], ['সিস্টেম লস সুমন', 'System Sumon'], ['প্যারা নাই রানা', 'Pera Nai Rana'],
  ['আইলসা আরিফ', 'Ailsha Arif'], ['অশান্ত শান্ত', 'Oshanto Shanto'], ['অশুভ শুভ', 'Oshuvo Shuvo'], ['নকল রতন', 'Nokol Roton'],
  ['ডুবন্ত রবি', 'Dubonto Robi'], ['ভাঙা হৃদয়', 'Bhanga Hridoy'], ['ব্যর্থ আশিক', 'Bertho Ashik'], ['শুকনা সাগর', 'Shukna Sagor'],
  ['তিতা মিঠু', 'Tita Mithu'], ['ম্যাও টাইগার', 'Meow Tiger'], ['কাগুজে বাঘ', 'Kaguje Bagh'], ['ঘুমন্ত বাঘ', 'Ghumonto Bagh'],
  ['হুদাই হিরো', 'Hudai Hero'], ['এক্সপায়ার্ড হিরো', 'Expired Hero'], ['নামেই রাজা', 'Namei Raja'], ['ভাড়াটে রাজা', 'Bharate Raja'],
  ['বেকার বস', 'Bekar Boss'], ['নিজেই বস', 'Nijei Boss'], ['আধা ওস্তাদ', 'Adha Ustad'], ['ভুয়া কিং', 'Bhua King'],
  ['জিরো জাহিদ', 'Zero Jahid'],
] as const;
let left: (typeof OFFERS)[number][] = [];

/** A few of them. None comes back before all the others have had their turn. */
export function knownNames(count: number): string[] {
  if (left.length < count) left = [...OFFERS];
  return Array.from({ length: count }, () => left.splice(Math.floor(Math.random() * left.length), 1)[0][language === 'bn' ? 0 : 1]);
}
