// The game speaks Bangla. English is a switch away, for friends who cannot read it.

/** Bangla text, as written in the code, to English. */
const ENGLISH: Record<string, string> = {
  'গরুর গাড়ি দৌড়': 'Ox Cart Race',
  'কম্পিউটারের সাথে': 'Race the computer',
  'বন্ধুর সাথে': 'Race friends',
  '২, ৩ বা ৪ জন': '2, 3 or 4 of you',
  'লেভেল {n}': 'Level {n}',
  'আসছে {n}%': 'Loading {n}%',
  'আমি তৈরি': 'I’m ready',
  'চালিয়ে যাও': 'Keep going',
  'নতুন দৌড়': 'New race',
  'রাস্তায় ফেরো': 'Back to the road',
  'বাড়ি': 'Home',
  'বন্ধুদের ডাকো': 'Invite friends',
  'লিংক কপি হয়েছে': 'Link copied',
  'জন': 'carts',
  'তোমার নাম': 'Your name',
  'শব্দ: আছে': 'Sound: on',
  'শব্দ: নেই': 'Sound: off',
  'স্টিয়ারিং: লাগাম': 'Steering: reins',
  'স্টিয়ারিং: তীর': 'Steering: arrows',
  'সাহায্য: আছে': 'Help: on',
  'সাহায্য: নেই': 'Help: off',
  'কৃতজ্ঞতা': 'Credits',
  'থামো': 'Stop',
  'হাট!': 'Hut!',
  'ছাড়ো!': 'Let go!',
  'ক্লান্ত': 'Tired',
  'পাক': 'Lap',
  'পাক {n}': 'Lap {n}',
  'শেষ পাক!': 'Last lap!',
  'সেরা পাক {time}': 'Best lap {time}',
  'উল্টা দিকে যাচ্ছো!': 'Wrong way!',
  'সামনে {name} {gap}': '{name} ahead {gap}',
  'পেছনে {name} {gap}': '{name} behind {gap}',
  'গ্রামের গাড়ি': 'Village cart',
  'দৌড়ের গাড়ি': 'Racing cart',
  'মালের গাড়ি': 'Loaded cart',
  'ছইওয়ালা গাড়ি': 'Covered cart',
  'সব রাস্তায় চলে': 'Good on any road',
  'জোরে ছোটে, সহজে উল্টায়': 'Fast, but tips easily',
  'কাদায় আটকায় না': 'Mud hardly slows it',
  'গরুর দম বেশি': 'Gallops the longest',
  'কাদার দৌড়': 'Muddy race',
  'বৃষ্টি হয়ে গেছে, কাদা এড়িয়ে চলো!': 'It has rained. Keep out of the mud!',
  'তুমি': 'You',
  'রহিম চাচা': 'Uncle Rahim',
  'কালু': 'Kalu',
  'জমিদার': 'The Jomidar',
  'লাল গাড়ি': 'Red cart',
  'নীল গাড়ি': 'Blue cart',
  'হলুদ গাড়ি': 'Yellow cart',
  'সবুজ গাড়ি': 'Green cart',
  '{name} এসেছে': '{name} is here',
  '{name} চলে গেছে': '{name} left',
  'কম্পিউটার চালাচ্ছে': 'computer driving',
  'দৌড় চলছে': 'The race is on',
  'ঘরে ঢুকছে…': 'Joining the room…',
  'লাইন কেটে গেছে। আবার ঢুকছে…': 'Connection lost. Joining again…',
  'এই ঘর ভরা। জায়গা হলেই ঢুকবে।': 'This room is full. You’ll join when there is space.',
  'সার্ভার পাওয়া যাচ্ছে না। আবার চেষ্টা চলছে…': 'Can’t reach the server. Trying again…',
  'গেমটা আসেনি। ইন্টারনেট দেখে আবার খোলো।': 'The game did not load. Check your internet and open it again.',
  'বন্ধুদের ডাকো!': 'Invite your friends!',
  'আয়, গরুর গাড়ি দৌড়াই!': 'Come race ox carts with me!',
  'এই লিংকটা পাঠাও:': 'Send this link:',
  'বাকিরা এখনো দৌড়াচ্ছে': 'The others are still racing',
  'আর {n} সেকেন্ড!': '{n} seconds left!',
  'আরও {n} জন বাকি': 'Waiting for {n} more',
  '{n} সেকেন্ডে শুরু': 'Starting in {n} seconds',
  'সবাই তৈরি হলেই শুরু': 'Starts when everyone is ready',
  'জিতেছো!': 'You won!',
  '{place} হয়েছো': 'You came {place}',
  '{name} {gap} সেকেন্ড পেছনে': '{name} was {gap} seconds behind',
  'আর {gap} সেকেন্ড হলেই {name}কে ধরতে!': '{gap} seconds more and you had caught {name}!',
  'বাঁকের আগে গরুর দম বাঁচাও, সোজা রাস্তায় হাট!': 'Save their breath before corners, gallop on the straights!',
  'আসছে…': 'coming…',
  'শেষ হয়নি': 'not finished',
  'আবার!': 'Again!',
  'মেনু': 'Menu',
  'পরের দৌড় আরও কঠিন': 'the next race is harder',
  'পরের দৌড় একটু সহজ': 'the next race is a little easier',
  'সবচেয়ে কঠিন': 'the hardest',
  'ফোনটা কাত করো': 'Turn your phone sideways',
  'না ঘুরলে ফোনের রোটেশন লক বন্ধ করো।': 'If nothing happens, switch off rotation lock.',
  'সোজা রেখেই খেলবো': 'Play upright anyway',
  'লাগাম ডানে-বামে টেনে গাড়ি ঘোরাও': 'Pull the reins left and right to steer',
  'তীর চেপে গাড়ি ঘোরাও': 'Hold an arrow to steer',
  'A আর D চেপে গাড়ি ঘোরাও, W চাপলে চলবে': 'W to go, A and D to steer',
  'চেপে ধরো, গরু ছুটবে!': 'Hold it, and they gallop!',
  'এবার ছাড়ো, গরু দম নিক': 'Now let go, let them breathe',
  'বাঁকে আস্তে, নইলে গাড়ি উল্টাবে!': 'Slow down in corners, or the cart tips!',
  'উড়াল শুরু!': 'Flying start!',
  'শুরুর ঠিক সময়ে হাট চাপলে গরু উড়াল দেয়!': 'Press Hut! right at the start signal, and they leap away!',
  'অন্য গাড়ির ঠিক পেছনে ছুটলে গরুর দম কম যায়!': 'Gallop close behind another cart, and they tire more slowly!',
  // What the drivers shout.
  'হেইট! হাট হাট হাট!': 'Hey! Hut hut hut!',
  'চল রে বাপ, চল!': 'Come on, old boy, go!',
  'দৌড়া রে, দৌড়া!': 'Run, you two, run!',
  'চল ধলা! চল লালু!': 'Go, Dhola! Go, Lalu!',
  'হুররর! হেট হেট!': 'Hurrr! Het het!',
  'ওই ধলা, বামে চাপ!': 'Dhola, lean left!',
  'ওই লালু, ডাইনে চাপ!': 'Lalu, lean right!',
  'টা টা! বাড়িত দেখা হইবো!': 'Ta-ta! See you at home!',
  'আমার লগে পারবি?': 'Think you can beat me?',
  'সর ব্যাটা, সর!': 'Shove over, you!',
  'রাস্তা কি তোর শ্বশুরের?': 'Does your father-in-law own this road?',
  'ওরে বাবা রে!': 'Oh, mother!',
  'আরে, ধাক্কা মারে ক্যান!': 'Hey, who’s shoving!',
  'উইড়া গেলাম রে!': 'We’re flying!',
  'ওই মিয়া, চোখে দেখো না?': 'Hey mister, are you blind?',
  'আমার গাড়িতে ধাক্কা!': 'You dare hit MY cart!',
  'আস্তে বাবা, আস্তে!': 'Easy, child, easy!',
  'এই, বামে যা! বামে!': 'Hey, left! Go left!',
  'বামে চল রে, বামে!': 'To the left, left!',
  'এই, ডাইনে যা! ডাইনে!': 'Hey, right! Go right!',
  'ডাইনে চল রে, ডাইনে!': 'To the right, right!',
  'থাম রে, থাম!': 'Whoa! Whoa!',
  'গেছে রে, কাদায় গেছে!': 'Oh no, into the mud!',
  'আমার লুঙ্গি শেষ!': 'There goes my lungi!',
  'গরু আর পারতেছে না ভাই!': 'They can’t run any more, brother!',
  'একটু দম নে রে বাপ!': 'Catch your breath, old boy!',
  'গরু তো না, রকেট!': 'These aren’t oxen, they’re rockets!',
  'সর সর সর!': 'Out of the way!',
  'আরে, আমারে ফালায়া যায়!': 'Hey, they’re leaving me behind!',
  'দাঁড়া, আইতাছি!': 'Wait, I’m coming!',
  'ধর ধর! উল্টায়া গেল!': 'Hold on! We’re tipping over!',
  'আরে, ক্ষেতে নামিস না!': 'Not into the field!',
  'শেষ পাক! জান লাগা!': 'Last lap! Give it everything!',
  'জিতছি রে, জিতছি! গরুরে মিষ্টি খাওয়ামু!': 'We won! Sweets for the oxen!',
  'আরেকটু হইলেই হইতো!': 'So close!',
  'গরুর দোষ না ভাই, রাস্তার দোষ!': 'Don’t blame the oxen, blame the road!',
  'হাট! হাট!': 'Hut! Hut!',
  'কী মিয়া, ঘুমাও নাকি?': 'Fallen asleep, mister?',
  'আরে, এইটা কী হইলো!': 'Hey, what just happened!',
  'চলো! জোরে চলো!': 'Go! Go faster!',
  'রাস্তা ছাড়ো! রাস্তা ছাড়ো!': 'Clear the road!',
  'কার এত বড় সাহস!': 'Who dares!',
  'চল বাবা, চল!': 'Go on, dears, go on!',
  'একটু সাইড দাও বাবা!': 'Let an old man past, child!',
  'যাও বাবা, যাও!': 'Off you go, child!',
};

export type Language = 'bn' | 'en';
export const language: Language = localStorage.getItem('language') === 'en' ? 'en' : 'bn';

/** The page starts over in the other language; an invite link in the address stays. */
export function switchLanguage(): void {
  localStorage.setItem('language', language === 'bn' ? 'en' : 'bn');
  location.reload();
}

/** Writes numbers with the digits of the language. */
export const digits = (text: string | number) =>
  language === 'en' ? String(text) : String(text).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);

/** The text in the player's language, with `{gaps}` filled in. Names people chose come out as they are. */
export function t(bangla: string, fill: Record<string, string | number> = {}): string {
  const text = language === 'en' ? (ENGLISH[bangla] ?? bangla) : bangla;
  return text.replace(/\{(\w+)\}/g, (gap, key: string) => (key in fill ? digits(fill[key]) : gap));
}

/** Translates what is written in the page itself. */
export function translatePage(): void {
  document.documentElement.lang = language;
  document.title = t(document.title);
  for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) el.textContent = t(el.textContent!.trim());
  for (const el of document.querySelectorAll<HTMLInputElement>('input[placeholder]')) {
    el.placeholder = el.ariaLabel = t(el.placeholder);
  }
}
