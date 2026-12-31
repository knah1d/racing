import { WIND } from '../sim/river.ts';
import type { Shown } from './cartModel.ts';
import { hoofbeat, huff, rattle } from './timber.ts';
import type { Place, Places } from './village.ts';

/** Loops hold a little extra at both ends, because MP3 files start and stop with a gap. */
const LEAD = 0.2;
const LOOPS = { fields: 22, crowd: 11, dhol: (64 * 60) / 132 / 2, wind: 24, water: 19, market: 24, night: 12, frying: 13.5 } as const;
const ONCE = ['roar', 'moo1', 'moo2', 'moo3', 'crow', 'rooster', 'hooves', 'creaks', 'voices', 'terns', 'wings', 'splash', 'wade', 'fireworks', 'munch'] as const;
/** Not fetched before somebody goes to the river, or to the fair. */
const RIVER: readonly string[] = ['wind', 'water', 'terns', 'wings', 'splash', 'wade'];
const FAIR: readonly string[] = ['market', 'night', 'frying', 'fireworks', 'munch'];
/** Those who have something to say about the race, only for whoever wants to hear them. */
const STANDS = ['mama', 'fuli', 'fans'];
/** Files with several short sounds in a row: how many, and seconds for each. */
const SETS = { hooves: [6, 0.25], creaks: [4, 0.7], terns: [4, 0.55], wade: [6, 0.35], fireworks: [4, 2], munch: [3, 1.05] } as const;

type Loop = keyof typeof LOOPS;
type Name = Loop | (typeof ONCE)[number];
/** Part of a recording: the file, and where in it, in seconds. */
export type Part = readonly [file: string, start: number, seconds: number];

const WHEEL_TURN = 4.9;
/** How many different ones of each noise there are, so that no two in a row are the same. */
const MADE = { hoof: 6, wood: 5, out: 3, in: 3 } as const;
type Made = keyof typeof MADE;
/** Samples per second. Nothing in them is higher than half of that. */
const MADE_RATE = 24000;
const HEARING = 45;
/** How loud the loudspeakers are, over everything on the road. */
const MIKE = 1.15;
/** Between a name and what comes after it, in seconds. */
const BREATH = 0.06;
const between = (from: number, to: number) => from + Math.random() * (to - from);

/** What a cart's hooves are heard through. One for each cart, because of every hoof there is a new sound to start. */
interface Strip {
  tone: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

interface Steps {
  strip: Strip;
  wheel: number;
  lap: number;
  winded: boolean;
  deep: boolean;
  ate: number;
}

/** Everything that can be heard. Silent until the player first touches the page, as browsers demand. */
export function createSound() {
  let on = localStorage.getItem('sound') !== 'off';
  /** What can be heard on the road where the player is. */
  let places: Places = { crowds: [], drums: [], herds: [], homes: [] };
  /** Whether that is the road by the river, or the one through the fair. */
  let river = false;
  let fair = false;
  const files = new Map<string, Promise<ArrayBuffer>>();
  let context: AudioContext | null = null;
  const all = [...Object.keys(LOOPS), ...ONCE] as Name[];
  request(all.filter((name) => !RIVER.includes(name) && !FAIR.includes(name)));

  function request(names: readonly string[]) {
    for (const name of names) {
      if (files.has(name)) continue;
      const file = fetch(`/sounds/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${name}: ${r.status}`))));
      // Reported once, when decoding; an early failure must not count as unhandled.
      file.catch(() => {});
      files.set(name, file);
      if (context) decode(context, name);
    }
  }
  let master: GainNode;
  /** Everything but the voices, so that it can make way for them. */
  let around: GainNode;
  let rumble: GainNode;
  let rumbleTone: BiquadFilterNode;
  let noise: AudioBuffer;
  let hiss: AudioBuffer;
  /** Wind in the ears, from the player's own speed. */
  let rush: GainNode;
  const made = new Map<Made, AudioBuffer[]>();
  const sounds = new Map<string, AudioBuffer>();
  const loops = new Map<Loop, { gain: GainNode; pan: StereoPannerNode }>();
  const steps = new Map<string, Steps>();
  const wait = { moo: 9, herd: 5, crow: 12, rooster: 20, tern: 3, bang: 6 };
  let quiet = true;
  /** Where the player is, and which way they look. */
  let ears = { x: 0, z: 0, yaw: 0 };
  /** The loudspeakers on their poles: what is said on the mike goes in here. */
  let mike: { into: AudioNode; gain: GainNode; pan: StereoPannerNode } | null = null;
  /** What is being said on it. */
  let call: { sources: AudioBufferSourceNode[]; ends: number } | null = null;
  /** Whoever is speaking now. */
  let voice: { source: AudioBufferSourceNode; loudness: GainNode; ends: number } | null = null;

  const volume = () => (on ? (quiet ? 0.25 : 1) : 0);
  /** Moves a setting smoothly, without clicks. */
  const ease = (param: AudioParam, value: number, seconds = 0.15) => param.setTargetAtTime(value, context!.currentTime, seconds);

  function build(c: AudioContext) {
    master = c.createGain();
    master.gain.value = 0;
    // Keeps a full field of carts from distorting.
    master.connect(c.createDynamicsCompressor()).connect(c.destination);
    around = c.createGain();
    around.connect(master);

    // Iron tyres on dirt: deep noise that gets louder and brighter with speed.
    noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const data = noise.getChannelData(0);
    let level = 0;
    for (let i = 0; i < data.length; i++) data[i] = (level = (level + (Math.random() * 2 - 1) * 0.04) * 0.985) * 3;
    hiss = c.createBuffer(1, c.sampleRate, c.sampleRate);
    hiss.getChannelData(0).forEach((_, i, white) => (white[i] = Math.random() * 2 - 1));
    const source = c.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    rumbleTone = c.createBiquadFilter();
    rumbleTone.type = 'lowpass';
    rumble = c.createGain();
    rumble.gain.value = 0;
    source.connect(rumbleTone).connect(rumble).connect(around);
    source.start();
    const air = c.createBiquadFilter();
    [air.type, air.frequency.value, air.Q.value] = ['bandpass', 620, 0.4];
    rush = c.createGain();
    rush.gain.value = 0;
    source.connect(air).connect(rush).connect(around);

    const make = { hoof: hoofbeat, wood: rattle, out: (rate: number, random: () => number) => huff(rate, random, true), in: (rate: number, random: () => number) => huff(rate, random, false) };
    const queue = (Object.entries(MADE) as [Made, number][]).flatMap(([name, count]) => Array<Made>(count).fill(name));
    // One after the other, or the first touch would stop a slow phone for a moment.
    const next = () => {
      const name = queue.shift();
      if (!name) return;
      const samples = make[name](MADE_RATE, Math.random);
      const buffer = c.createBuffer(1, samples.length, MADE_RATE);
      buffer.getChannelData(0).set(samples);
      if (name === 'hoof') blend(buffer);
      made.set(name, [...(made.get(name) ?? []), buffer]);
      setTimeout(next, 30);
    };
    next();

    for (const name of files.keys()) decode(c, name);
  }

  function decode(c: AudioContext, name: string) {
    files.get(name)!.then((bytes) => c.decodeAudioData(bytes)).then((buffer) => {
      sounds.set(name, buffer);
      if (name === 'hooves') made.get('hoof')?.forEach(blend);
      if (!(name in LOOPS)) return;
      const player = c.createBufferSource();
      player.buffer = buffer;
      player.loop = true;
      player.loopStart = LEAD;
      player.loopEnd = LEAD + LOOPS[name as Loop];
      const gain = c.createGain();
      gain.gain.value = 0;
      const pan = c.createStereoPanner();
      player.connect(gain).connect(pan).connect(around);
      player.start(0, LEAD);
      loops.set(name as Loop, { gain, pan });
    }).catch((error) => console.error('Missing sound', name, error));
  }

  /** Lays a recorded hoof, slowed down to the weight of an ox, over a made one. */
  function blend(hoof: AudioBuffer) {
    const recorded = sounds.get('hooves');
    if (!recorded) return;
    const from = recorded.getChannelData(0);
    const [count, length] = SETS.hooves;
    const start = Math.floor(Math.random() * count) * length * recorded.sampleRate;
    const step = (0.65 * recorded.sampleRate) / MADE_RATE;
    hoof.getChannelData(0).forEach((_, i, all) => (all[i] += 0.42 * (from[Math.floor(start + i * step)] ?? 0)));
  }

  function lay(c: AudioContext): Strip {
    const [tone, gain, pan] = [c.createBiquadFilter(), c.createGain(), c.createStereoPanner()];
    tone.type = 'lowpass';
    tone.connect(gain).connect(pan).connect(around);
    return { tone, gain, pan };
  }

  /** Browsers allow sound only after a touch or key press, and may stop it again later. */
  function wake() {
    if (document.hidden) return;
    if (!context) build((context = new AudioContext()));
    if (context.state !== 'running') void context.resume();
    ease(master.gain, volume());
  }
  for (const type of ['pointerup', 'keydown'] as const) addEventListener(type, wake);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void context?.suspend();
    else if (context) wake();
  });

  function play(name: (typeof ONCE)[number], gain: number, pan = 0, rate = 1) {
    const buffer = sounds.get(name);
    if (!buffer || gain < 0.004) return;
    const c = context!;
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const loudness = c.createGain();
    loudness.gain.value = gain;
    const side = c.createStereoPanner();
    side.pan.value = Math.min(1, Math.max(-1, pan));
    source.connect(loudness).connect(side).connect(around);
    if (name in SETS) {
      const [count, length] = SETS[name as keyof typeof SETS];
      // MP3 files start with a few hundredths of silence.
      source.start(0, Math.floor(Math.random() * count) * length, length);
    } else source.start();
  }
  /** Starts one of the noises that were made at the start. Whoever calls it leads it on. */
  function start(name: Made, rate: number) {
    const source = context!.createBufferSource();
    const list = made.get(name) ?? [];
    source.buffer = list[Math.floor(Math.random() * list.length)] ?? null;
    source.playbackRate.value = rate;
    source.start();
    return source;
  }
  function sound(name: Made, gain: number, pan: number, rate: number) {
    if (gain < 0.01 || context?.state !== 'running') return;
    const loudness = context.createGain();
    loudness.gain.value = gain;
    const side = context.createStereoPanner();
    side.pan.value = Math.min(1, Math.max(-1, pan));
    start(name, rate).connect(loudness).connect(side).connect(around);
  }
  const moo = (gain: number, pan = 0, rate = 1) =>
    play((['moo1', 'moo2', 'moo3'] as const)[Math.floor(Math.random() * 3)], gain, pan, rate * between(0.86, 1));

  /** How loud and how far to the right something is. */
  const from = ({ x, z }: { x: number; z: number }, reach: number) => {
    const [dx, dz] = [x - ears.x, z - ears.z];
    const distance = Math.hypot(dx, dz);
    const right = (-dx * Math.cos(ears.yaw) + dz * Math.sin(ears.yaw)) / Math.max(distance, 4);
    return { near: 1 / (1 + (distance / reach) ** 2), pan: right * 0.8, distance };
  };

  /** Something wet: a hoof pulled out of the mud, or a cart splashing into it. */
  function squelch(gain: number, pan: number, length: number) {
    if (gain < 0.01) return;
    const c = context!;
    const now = c.currentTime;
    const source = c.createBufferSource();
    source.buffer = noise;
    const tone = c.createBiquadFilter();
    tone.type = 'bandpass';
    tone.Q.value = 3;
    // Upwards, like a kiss.
    tone.frequency.setValueAtTime(between(220, 320), now);
    tone.frequency.exponentialRampToValueAtTime(between(900, 1500), now + length);
    const loudness = c.createGain();
    loudness.gain.setValueAtTime(0.001, now);
    loudness.gain.exponentialRampToValueAtTime(gain * 9, now + length * 0.3);
    loudness.gain.exponentialRampToValueAtTime(0.001, now + length);
    const side = c.createStereoPanner();
    side.pan.value = Math.min(1, Math.max(-1, pan));
    source.connect(tone).connect(loudness).connect(side).connect(around);
    source.start(now, Math.random() * 2, length);
  }

  function buildHorns(c: AudioContext) {
    const [low, high] = [c.createBiquadFilter(), c.createBiquadFilter()];
    [low.type, high.type] = ['highpass', 'lowpass'];
    [low.frequency.value, high.frequency.value] = [420, 3400];
    const rasp = c.createWaveShaper();
    rasp.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 3) * 0.6);
    const [gain, pan] = [c.createGain(), c.createStereoPanner()];
    gain.gain.value = MIKE;
    low.connect(rasp).connect(high).connect(gain);
    // Every pole is a little later than the one before.
    for (const [late, share] of [[0.11, 0.24], [0.23, 0.13], [0.41, 0.07]]) {
      const [delay, fainter] = [c.createDelay(0.5), c.createGain()];
      [delay.delayTime.value, fainter.gain.value] = [late, share];
      high.connect(delay).connect(fainter).connect(gain);
    }
    gain.connect(pan).connect(master);
    return { into: low, gain, pan };
  }

  /** Takes the mike away from whoever has it. */
  function unplug() {
    call?.sources.forEach((source) => source.stop());
    call = null;
  }
  /** Nobody talks over somebody else. */
  function hush() {
    if (!voice) return;
    voice.loudness.gain.setTargetAtTime(0, context!.currentTime, 0.015);
    voice.source.stop(context!.currentTime + 0.08);
    voice = null;
  }

  return {
    /** Goes to another road. Cheap to call when nothing changes. */
    visit(next: Places) {
      if (next === places) return;
      [places, river, fair] = [next, !!next.shores, !!next.horns];
      if (river) request(RIVER);
      if (fair) request(FAIR);
    },
    isOn: () => on,
    toggle() {
      on = !on;
      localStorage.setItem('sound', on ? 'on' : 'off');
      wake();
    },
    /** A drum beat for the countdown; the last one is higher and longer. */
    beat(last: boolean) {
      if (!context || context.state !== 'running') return;
      const now = context.currentTime;
      const length = last ? 0.7 : 0.35;
      const skin = context.createOscillator();
      skin.frequency.setValueAtTime(last ? 260 : 170, now);
      skin.frequency.exponentialRampToValueAtTime(last ? 95 : 62, now + 0.12);
      const hit = context.createGain();
      hit.gain.setValueAtTime(0.9, now);
      hit.gain.exponentialRampToValueAtTime(0.001, now + length);
      skin.connect(hit).connect(around);
      skin.start(now);
      skin.stop(now + length);
      if (last) play('roar', 0.5);
    },
    /** Coins dropping into the purse, one after the other. */
    coins(count: number) {
      if (context?.state !== 'running') return;
      for (let i = 0; i < count; i++) {
        const at = context.currentTime + 0.1 + i * 0.09;
        // Two tones that do not fit together sound like metal.
        for (const [pitch, gain] of [[2350 + i * 70, 0.14], [3730 + i * 110, 0.08]]) {
          const ring = context.createOscillator();
          ring.frequency.value = pitch;
          const fade = context.createGain();
          fade.gain.setValueAtTime(0.0001, at);
          fade.gain.exponentialRampToValueAtTime(gain, at + 0.004);
          fade.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
          ring.connect(fade).connect(around);
          ring.start(at);
          ring.stop(at + 0.34);
        }
      }
    },
    /** People are glad about something new. */
    applaud: () => context?.state === 'running' && play('roar', 0.9),
    /** Plays one line from a file of voices. `who` is where it comes from; null for the player's own driver. `over` lets the mike go on talking. */
    speak(start: number, seconds: number, who: { x: number; z: number } | null, loud = 1, file = 'voices', over = false) {
      const buffer = sounds.get(file);
      if (!buffer || context?.state !== 'running') return;
      const now = context.currentTime;
      if (!over) unplug();
      hush();
      const { near, pan } = who ? from(who, 14) : { near: 1, pan: 0 };
      const source = context.createBufferSource();
      source.buffer = buffer;
      const loudness = context.createGain();
      loudness.gain.value = 1.15 * near * loud;
      const side = context.createStereoPanner();
      side.pan.value = pan;
      source.connect(loudness).connect(side).connect(master);
      source.start(now, Math.max(0, start - 0.03), seconds + 0.1);
      voice = { source, loudness, ends: now + seconds };
    },
    /** Fetches what the man on the loudspeaker and the others beside the road say. */
    hire: () => request(STANDS),
    /** Fetches how a name is called. */
    learn: (file: string) => request([file]),
    has: (file: string) => sounds.has(file),
    unplug,
    /** Says something on the mike: thin, a little broken, and back again from the far end of the road. Several parts follow each other, and one that is not here yet is left out. Returns how long it takes, in seconds. */
    announce(parts: readonly Part[]): number {
      const known = parts.filter(([file, , seconds]) => seconds && sounds.has(file));
      if (!known.length || context?.state !== 'running') return 0;
      mike ??= buildHorns(context);
      unplug();
      hush();
      let at = context.currentTime;
      const sources = known.map(([file, start, seconds]) => {
        const source = context!.createBufferSource();
        source.buffer = sounds.get(file)!;
        source.connect(mike!.into);
        source.start(at, Math.max(0, start - 0.03), seconds + 0.1);
        at += seconds + BREATH;
        return source;
      });
      call = { sources, ends: at };
      return at - context.currentTime;
    },
    /** The stick on the rump of an ox: a dry crack with a thud under it. */
    crack(at: { x: number; z: number }) {
      if (context?.state !== 'running') return;
      const { near, pan } = from(at, 8);
      if (near < 0.05) return;
      const now = context.currentTime;
      const side = context.createStereoPanner();
      side.pan.value = pan;
      side.connect(around);
      const snap = context.createBufferSource();
      snap.buffer = hiss;
      const tone = context.createBiquadFilter();
      tone.type = 'bandpass';
      tone.frequency.value = between(1900, 2700);
      tone.Q.value = 0.8;
      const sharp = context.createGain();
      sharp.gain.setValueAtTime(1.5 * near, now);
      sharp.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      snap.connect(tone).connect(sharp).connect(side);
      snap.start(now, Math.random() * 0.8, 0.09);
      const skin = context.createOscillator();
      skin.frequency.setValueAtTime(between(210, 250), now);
      skin.frequency.exponentialRampToValueAtTime(82, now + 0.07);
      const thud = context.createGain();
      thud.gain.setValueAtTime(0.75 * near, now);
      thud.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      skin.connect(thud).connect(side);
      skin.start(now);
      skin.stop(now + 0.15);
    },
    /** A hoof of this cart has just come down. */
    hoof(id: string, cart: Shown) {
      const strip = steps.get(id)?.strip;
      if (!strip || context?.state !== 'running') return;
      const [loud, pan] = [strip.gain.gain.value, strip.pan.pan.value];
      // Far away they all run into one.
      if (loud < 0.02) return;
      if (cart.on === 'water' && cart.mud > 0.3) play('wade', 1.1 * loud, pan, between(0.75, 1.05));
      else if (cart.on === 'planks') play('hooves', 1.4 * loud, pan, between(0.8, 1));
      else {
        start('hoof', between(0.85, 1.15)).connect(strip.tone);
        if (cart.on === 'earth' && cart.mud > 0.3) squelch(0.9 * loud, pan, between(0.12, 0.2));
      }
    },
    /** A wheel that has just hit something. Light knocks are only part of the rumble. */
    thump(at: { x: number; z: number }, force: number, mine: boolean) {
      const { near, pan } = from(at, 7);
      const loud = (mine ? 1 : near) * force;
      if (loud < 0.08) return;
      sound('wood', 0.75 * loud, pan * 0.7, between(0.7, 0.85) + 0.25 * force);
      if (force > 0.5) play('creaks', 0.4 * loud, pan, between(0.6, 0.8));
    },
    /** The player's own oxen breathe. `tired` 0..1. */
    breathe(out: boolean, tired: number) {
      sound(out ? 'out' : 'in', (out ? 0.1 : 0.05) + (out ? 0.24 : 0.14) * tired, between(-0.25, 0.25), between(0.9, 1.1));
    },
    /** A cart along the fence: bamboo that bends and scratches. */
    scrape(at: { x: number; z: number }, force: number, mine: boolean) {
      const { near, pan } = from(at, 7);
      const loud = (mine ? 1 : near) * force;
      sound('wood', 0.5 * loud, pan, between(1.15, 1.5));
      play('creaks', 0.45 * loud, pan, between(0.9, 1.25));
    },
    /** Two carts knocking together: wood on wood, a deep thud, and now and then an ox that minds. */
    clash(at: { x: number; z: number }, force: number) {
      if (context?.state !== 'running') return;
      const { near, pan } = from(at, 10);
      const loud = near * (0.35 + 0.65 * force);
      if (loud < 0.04) return;
      const now = context.currentTime;
      const side = context.createStereoPanner();
      side.pan.value = pan;
      side.connect(around);
      const ring = (type: OscillatorType, pitch: number, to: number, gain: number, start: number, length: number) => {
        const wood = context!.createOscillator();
        wood.type = type;
        wood.frequency.setValueAtTime(pitch, start);
        wood.frequency.exponentialRampToValueAtTime(to, start + length);
        const fade = context!.createGain();
        fade.gain.setValueAtTime(gain * loud, start);
        fade.gain.exponentialRampToValueAtTime(0.001, start + length);
        wood.connect(fade).connect(side);
        wood.start(start);
        wood.stop(start + length + 0.02);
      };
      ring('sine', 120, 48, 1.1, now, 0.22);
      // The planks answer a moment later.
      ring('triangle', between(380, 460), 210, 0.6, now, 0.06);
      ring('triangle', between(520, 640), 300, 0.4, now + between(0.05, 0.08), 0.05);
      const splinter = context.createBufferSource();
      splinter.buffer = hiss;
      const tone = context.createBiquadFilter();
      tone.type = 'bandpass';
      tone.frequency.value = between(900, 1300);
      tone.Q.value = 1.2;
      const sharp = context.createGain();
      sharp.gain.setValueAtTime(1.3 * loud, now);
      sharp.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      splinter.connect(tone).connect(sharp).connect(side);
      splinter.start(now, Math.random() * 0.8, 0.12);
      play('creaks', 0.7 * loud, pan, between(0.8, 1.1));
      if (force > 0.45 && Math.random() < 0.4) moo(0.5 * near, pan, 1.1);
    },
    /** What the film before a race needs: a sandal on the road, a biri that flies off, and where it lands: in tea or in a lungi. */
    stunt(name: 'slap' | 'flick' | 'plop' | 'sizzle', at: { x: number; z: number }) {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      const side = context.createStereoPanner();
      side.pan.value = from(at, 20).pan;
      // A joke has to be heard, even while somebody is talking.
      side.connect(master);
      /** A breath of noise from one pitch to another. */
      const puff = (type: BiquadFilterType, pitch: number, to: number, gain: number, late: number, length: number, rise = 0.004) => {
        const air = context!.createBufferSource();
        air.buffer = hiss;
        air.loop = true;
        const tone = context!.createBiquadFilter();
        [tone.type, tone.Q.value] = [type, 1.1];
        tone.frequency.setValueAtTime(pitch, now + late);
        tone.frequency.exponentialRampToValueAtTime(to, now + late + length);
        const loudness = context!.createGain();
        loudness.gain.setValueAtTime(0.0001, now + late);
        loudness.gain.exponentialRampToValueAtTime(gain, now + late + rise);
        loudness.gain.exponentialRampToValueAtTime(0.0001, now + late + length);
        air.connect(tone).connect(loudness).connect(side);
        air.start(now + late, Math.random() * 0.8, length + 0.02);
      };
      /** A drop: a short note that slides up. */
      const drop = (pitch: number, to: number, gain: number, late: number, length: number) => {
        const water = context!.createOscillator();
        water.frequency.setValueAtTime(pitch, now + late);
        water.frequency.exponentialRampToValueAtTime(to, now + late + length);
        const loudness = context!.createGain();
        loudness.gain.setValueAtTime(0.0001, now + late);
        loudness.gain.exponentialRampToValueAtTime(gain, now + late + 0.008);
        loudness.gain.exponentialRampToValueAtTime(0.0001, now + late + length);
        water.connect(loudness).connect(side);
        water.start(now + late);
        water.stop(now + late + length + 0.02);
      };
      if (name === 'slap') {
        puff('bandpass', between(480, 620), 260, 1.3, 0, 0.07);
        // The sole slaps his heel a moment later.
        puff('bandpass', between(1500, 2000), 900, 0.85, 0.11, 0.045);
      } else if (name === 'flick') {
        puff('highpass', 3200, 2400, 0.5, 0, 0.03);
        puff('bandpass', 700, 3200, 0.75, 0.02, 0.24, 0.12);
      } else {
        if (name === 'plop') {
          drop(330, 1050, 0.9, 0, 0.09);
          drop(520, 1500, 0.4, 0.13, 0.07);
          drop(700, 1700, 0.2, 0.24, 0.05);
        }
        puff('highpass', 5200, 3000, name === 'plop' ? 0.5 : 0.75, name === 'plop' ? 0.05 : 0, name === 'plop' ? 0.7 : 1.1, 0.03);
      }
    },
    /** One of the oxen has something to say. */
    moo: () => context?.state === 'running' && moo(0.8, between(-0.3, 0.3), 1.05),
    /** A flock of birds taking off. */
    flutter(at: { x: number; z: number }) {
      if (context?.state !== 'running') return;
      const { near, pan } = from(at, 30);
      play('wings', 0.8 * near, pan);
      play('wings', 0.5 * near, pan, 0.88);
      play('terns', 0.12 * near, pan, 0.8);
    },
    /** Call once per frame. `resting` means the menu is open, `joy` 1 that the player has just won, and `thrill` 0..1 how exciting the race is. */
    update(carts: Iterable<readonly [string, Shown]>, selfId: string, yaw: number, resting: boolean, joy: number, thrill: number, dt: number) {
      if (!context || context.state !== 'running') return;
      if (quiet !== resting) {
        quiet = resting;
        ease(master.gain, volume(), 0.3);
      }
      const all = [...carts];
      const self = all.find(([id]) => id === selfId)?.[1];
      if (!self) return;

      ears = { x: self.x, z: self.z, yaw };
      const gather = (list: Place[], reach: number) => {
        let [total, pan] = [0, 0];
        for (const place of list) {
          const heard = from(place, reach);
          total += heard.near * place.size;
          pan += heard.near * place.size * heard.pan;
        }
        return { total, pan: total ? pan / total : 0 };
      };

      const pace = Math.abs(self.speed);
      // Bamboo rattles, sand and water swallow the noise of wheels.
      const rough = 0.75 + Math.min(1, (self.shaking ?? 0) * 1.6);
      ease(rumble.gain, Math.min(1, pace / 12) * (self.on === 'planks' ? 1 : river ? 0.34 : self.offRoad ? 0.6 : 0.42) * rough, 0.06);
      ease(rush.gain, 0.34 * Math.min(1, pace / 12) ** 2);
      ease(rumbleTone.frequency, (90 + pace * 26) * (1 - 0.5 * self.mud));
      const hear = (name: Loop, gain: number, pan = 0) => {
        const loop = loops.get(name);
        if (!loop) return;
        ease(loop.gain.gain, gain, 0.25);
        ease(loop.pan.pan, pan, 0.25);
      };
      const crowd = gather(places.crowds, 11);
      // People get louder when somebody gallops past them.
      const loud = 0.65 + 0.35 * Math.min(1, pace / 12);
      hear('crowd', Math.max(joy, Math.min(0.85, crowd.total / 26 + 0.45 * thrill) * loud), crowd.pan * (1 - joy));
      const drums = gather(places.drums, 17);
      hear('dhol', Math.max(joy, Math.min(0.75, drums.total * 0.5 + 0.4 * thrill)), drums.pan * (1 - joy));
      // The crowd lets a winner finish what they are shouting, and then roars.
      const listening = (joy && voice && voice.ends > context.currentTime) || (call && call.ends > context.currentTime);
      ease(around.gain, listening ? 0.5 : 1);
      const hushed = 0.5 * Math.min(1, crowd.total / 26);
      hear('fields', river || fair ? 0 : 0.8 - hushed);
      hear('market', fair ? 0.62 - 0.4 * hushed : 0);
      hear('night', fair ? 0.16 - 0.2 * hushed : 0);
      const pans = gather(places.pans ?? [], 6);
      hear('frying', Math.min(0.55, pans.total * 0.55), pans.pan);
      if (mike) {
        // In a menu everything is quiet, but he is still heard.
        ease(mike.gain.gain, quiet ? MIKE * 1.6 : MIKE, 0.2);
        // At the fair he comes from the horns that hang there.
        ease(mike.pan.pan, gather(places.horns ?? [], 26).pan * 0.5, 0.2);
      }
      // The wind is loudest in the face, and falls silent behind another cart.
      const against = -Math.cos(self.heading - WIND) * (0.4 + 0.6 * Math.min(1, pace / 8));
      hear('wind', river ? (0.55 + 0.4 * against) * (1 - 0.75 * self.shelter * Math.max(0, against)) * (1 - hushed) : 0);
      const shore = gather(places.shores ?? [], 13);
      hear('water', Math.min(0.8, shore.total * 0.75) * (1 - hushed), shore.pan);

      for (const [id, { strip }] of steps) {
        if (all.some(([other]) => other === id)) continue;
        strip.pan.disconnect();
        steps.delete(id);
      }
      for (const [id, cart] of all) {
        let step = steps.get(id);
        if (!step) steps.set(id, (step = { strip: lay(context), wheel: 0, lap: cart.lap, winded: cart.winded, deep: false, ate: cart.ate }));
        const mine = id === selfId;
        const { near, pan, distance } = mine ? { near: 1, pan: 0, distance: 0 } : from(cart, 9);
        const speed = Math.abs(cart.speed);
        if (cart.lap > step.lap && step.lap > 0) play('roar', mine ? 0.9 : 0.5);
        if (cart.winded && !step.winded) moo(0.5 * near, pan);
        if (cart.ate > step.ate) play('munch', 0.85 * near, pan, between(0.8, 0.95));
        step.ate = cart.ate;
        step.lap = cart.lap;
        step.winded = cart.winded;
        const wading = cart.on === 'water' && cart.mud > 0.3;
        const muddy = cart.on === 'earth' && cart.mud > 0.3;
        if (!step.deep && muddy) squelch(0.9 * near, pan, 0.45);
        if (!step.deep && wading) play('splash', 0.75 * near, pan, between(0.85, 1));
        step.deep = muddy || wading;
        const { strip } = step;
        const soft = cart.on === 'sand' ? 0.6 : 1 - 0.5 * cart.mud;
        strip.gain.gain.value = distance > HEARING ? 0 : 0.36 * near * soft * (0.35 + 0.65 * Math.min(1, speed / 12));
        strip.pan.pan.value = Math.min(1, Math.max(-1, pan));
        // Sand and grass swallow everything but the thump.
        strip.tone.frequency.value = cart.on === 'sand' || cart.offRoad ? 420 : 9000;
        if (distance > HEARING || speed < 0.3) continue;

        step.wheel += (dt * speed) / WHEEL_TURN;
        if (step.wheel >= 0.5) {
          step.wheel %= 0.5;
          if (Math.random() < 0.75) play('creaks', (cart.on === 'planks' ? 0.6 : 0.2) * near * between(0.4, 1), pan, between(0.6, 0.95));
        }
      }

      const due = (key: keyof typeof wait, min: number, max: number) => {
        wait[key] -= dt;
        if (wait[key] > 0) return false;
        wait[key] = between(min, max);
        return true;
      };
      /** One of the places in earshot, the nearest most often. */
      const pick = (list: Place[], reach: number) => {
        const heard = list.map((place) => from(place, reach)).filter((h) => h.near > 0.12);
        return heard.sort((a, b) => b.near * Math.random() - a.near * Math.random())[0];
      };
      if (due('moo', 14, 34)) moo(0.32);
      if (due('herd', 5, 14)) {
        const cow = pick(places.herds, 14);
        if (cow) moo(0.55 * cow.near, cow.pan, 0.95);
      }
      if (river && due('tern', 3, 11)) play('terns', between(0.05, 0.15), between(-0.9, 0.9), between(0.92, 1.06));
      if (fair && due('bang', 5, 18)) play('fireworks', between(0.12, 0.3), between(-0.8, 0.8), between(0.9, 1.05));
      if (!river && !fair && due('crow', 9, 26)) play('crow', between(0.06, 0.16), between(-0.8, 0.8), between(0.95, 1.05));
      if (due('rooster', 18, 45)) {
        const home = pick(places.homes, 24);
        if (home) play('rooster', 0.3 * home.near, home.pan, between(0.95, 1.03));
      }
    },
  };
}
