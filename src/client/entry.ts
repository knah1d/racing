// The film before a race: the player's driver strolls up smoking, is told off on the loudspeaker, could not care less,
// flicks his biri into the wrong place and leaps onto his cart. Whoever has seen that already only sees the leap.
import * as THREE from 'three';
import type { CartState } from '../sim/cart.ts';
import { today, type createAnnouncer } from './announcer.ts';
import { STAND } from './cartModel.ts';
import { RUN, STOPPING, WALK, type Act } from './driver.ts';
import lines from './fans.json';
import type { createDust } from './dust.ts';
import type { Antic, createHosts } from './hosts.ts';
import { el } from './input.ts';
import type { Saying } from './repertoire.ts';
import { bar, model } from './shapes.ts';
import type { createSound } from './sound.ts';
import type { createVoices } from './voices.ts';

type Clip = readonly [text: string, start: number, seconds: number];
const [SHRUG, SHOUT] = [lines.me.shrug, lines.me.jump] as unknown as [Clip[], Clip[]];

// Places round the cart: metres outwards, away from the middle of the road; up; and ahead of the middle of the oxen.
/** Where he stops, how far he steps back, and where he takes off. */
const [MARK, BACK, OFF] = [[1.95, -2.35], [3.2, -2.79], [1.62, -2.6]] as const;
/** He comes up the road, a little towards the cart, in radians. */
const ASLANT = 0.06;
/** Seconds of walking before he begins to stop, and until he stands. The way he goes is that of the captured steps, or his feet would slide. */
const [PACING, STROLL] = [1.7, 3.05];
/** Where he is in his stride at first, in seconds: a stop goes on from there. */
const STRIDE = 0.05 + 2 * WALK.seconds - PACING;
/** Seconds after the first one, and after he starts to run, in which a foot comes down. */
const [STEPS, STRIDES] = [[0.27, 0.85, 1.41, 2.05, 2.55], [0.01, 0.42]] as const;
/** How long he runs, and where he is in his stride when he takes off, from his left foot. */
const [UP, TOE] = [0.55, 0.5 + RUN.seconds];
/** In the air, on his way to the cart, in seconds; and what pulls him down, in m/s². He takes his time up there. */
const [AIRBORNE, FALL] = [0.78, 12];
/** How far his hips go down before he takes off, up on his toes, down again before he lands, and on when he does, in metres. */
const [DIP, TIPTOE, BENT, GIVE] = [0.16, 0.07, 0.05, 0.24];
/** How fast he goes up and comes down, in m/s; and so long he pushes himself off, and his knees give way. */
const RISE = (STAND[1] - TIPTOE) / AIRBORNE + (FALL * AIRBORNE) / 2;
const LAND = FALL * AIRBORNE - RISE;
const [PUSH, GIVES] = [(2 * (DIP + TIPTOE)) / RISE, (2 * GIVE) / LAND];
/** The biri is as long on the way. */
const FLIGHT = 0.9;
/** After he has landed, in seconds: the race may begin, the camera is behind the cart again, and he rides as always. */
const [SETTLED, BEHIND, RIDING] = [0.35, 1.4, 1.5];
/** The first two when a race does not wait. */
const [AT_ONCE, SOON] = [0.05, 0.9];
/** A tap that opened the film must not end it. */
const BUSY = 0.5;
/** All of it is shown in so many visits, and after that once a day. */
const OFTEN = 4;

/** `over` goes from 0 to 1 while the time goes from one moment to another. */
const { smoothstep: over, clamp, lerp } = THREE.MathUtils;
/** Up from 0 to 1 and down again. */
const pulse = (time: number, from: number, to: number) => Math.sin(Math.PI * clamp((time - from) / (to - from), 0, 1));
const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const vector = () => new THREE.Vector3();

/** All of it; only the leap; or the leap during a countdown, with everything on the screen that is needed for the start. */
export type Film = 'whole' | 'leap' | 'quick';

/** When everything happens, in seconds. What is left out never happens. */
interface Script {
  film: Film;
  tease: number;
  /** His face alone, his eyes going to the loudspeaker, one eyebrow going up, and what he says. */
  face: number;
  eyes: number;
  shrug: number;
  /** His hand is at the biri, lets go of it, it lands, and মামা finds words. */
  grab: number;
  flick: number;
  plop: number;
  outcry: number;
  /** He runs up, takes off and lands. The race may begin, and the camera is back. */
  run: number;
  leap: number;
  land: number;
  free: number;
  behind: number;
  shrugs: Clip;
  shout: Clip;
  jokes: { tease: Saying<string>; outcry: Saying<string> } | null;
  /** The biri lands in the lungi, and not in the tea. */
  burns: boolean;
}

export function createEntry({ sound, dust, voices, mama, hosts, landed }: {
  sound: ReturnType<typeof createSound>;
  dust: ReturnType<typeof createDust>;
  voices: ReturnType<typeof createVoices>;
  mama: ReturnType<typeof createAnnouncer>;
  hosts: ReturnType<typeof createHosts>;
  /** Called once when he lands on the cart. `side` is where he came from, 1 for its left. */
  landed: (side: number, film: Film) => void;
}) {
  const strip = el('film');
  const stump = model([bar([0, -0.055, 0], [0, 0.05, 0], 0.006, 0x8a6236, 0.01), bar([0, 0.05, 0], [0, 0.058, 0], 0.01, 0xff6a1c, 0.008), bar([0, -0.03, 0], [0, -0.022, 0], 0.0085, 0xb02a24)]);
  stump.scale.setScalar(1.9);
  stump.visible = false;

  let script: Script | null = null;
  let time = 0;
  let was = 0;
  /** 1 when the way out of the road is to the left of the cart. */
  let out = 1;
  let cart: CartState | null = null;
  let ground = 0;
  let owed = 0;
  let shown = false;
  /** How often all of it has been seen, and on which day. */
  let [times = 0, last = 0] = (localStorage.getItem('film') ?? '').split(' ').map(Number);
  const [tip, hand, goal, eye, aim, spot] = [vector(), vector(), vector(), vector(), vector(), vector()];
  const own = { from: vector(), way: new THREE.Quaternion(), fov: 50 };

  /** A place round the cart, in the world. */
  const at = (side: number, up: number, ahead: number, into = vector()) => {
    const { x, z, cartHeading } = cart!;
    const [sin, cos] = [Math.sin(cartHeading), Math.cos(cartHeading)];
    return into.set(x + sin * ahead + cos * out * side, ground + up, z + cos * ahead - sin * out * side);
  };
  /** Whether a moment lies in the last step. */
  const now = (moment: number) => was < moment && time >= moment;
  /** Nobody finishes a sentence from a picture that is gone. */
  const hush = () => {
    mama.hush();
    voices.hush();
  };
  const end = () => {
    if (!script) return;
    if (time < script.land) hush();
    script = null;
    stump.visible = false;
    strip.hidden = true;
    document.documentElement.classList.remove('filming');
  };
  /** Straight to the moment in which he lands. */
  function skip() {
    if (time < BUSY) return;
    hush();
    [was, time] = [script!.land - 0.02, script!.land - 0.01];
    stump.visible = false;
  }
  const canSkip = () => script && time < script.land - 0.1;
  // Only there: a tap anywhere else is often a mistake.
  el('hop').addEventListener('click', () => canSkip() && skip());
  // Before anybody else hears of the key: it means nothing more than this.
  addEventListener('keydown', (e) => {
    if (!canSkip() || !['Enter', 'Space', 'Escape'].includes(e.code)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (!e.repeat) skip();
  }, true);

  /** How far he would have to turn to look at মামা from where he stops, in radians to the left. */
  function turned(): number {
    hosts.face(spot).sub(at(MARK[0], 0, MARK[1], tip));
    const { cartHeading } = cart!;
    const [sin, cos] = [Math.sin(cartHeading), Math.cos(cartHeading)];
    return Math.atan2(spot.x * cos - spot.z * sin, spot.x * sin + spot.z * cos);
  }
  const mamaSide = () => Math.sign(turned()) || 1;

  /** Where the biri is on its way, `share` 0..1. */
  const flown = (share: number, into: THREE.Vector3) => {
    into.lerpVectors(hand, goal, share);
    into.y += (0.5 + 0.09 * hand.distanceTo(goal)) * 4 * share * (1 - share);
    return into;
  };

  /** What he does at this moment. */
  function act(): Act | null {
    if (!script) return null;
    const { eyes, shrug, grab, flick, run, leap, land, shrugs } = script;
    const [turn, side] = [turned(), mamaSide()];
    // How far he still has to go.
    const tenth = clamp((time - PACING) * 10, 0, STOPPING.length - 1.001);
    const gone = lerp(STOPPING[Math.floor(tenth)], STOPPING[Math.floor(tenth) + 1], tenth % 1);
    const left = Math.max(0, PACING - time) * (WALK.metres / WALK.seconds) + STOPPING[STOPPING.length - 1] - gone;
    const stopped = time - PACING - 1.95;
    const talks = time > shrug && time < shrug + shrugs[2] - 0.15;
    const chatter = talks ? Math.max(0, Math.sin((time - shrug) * 17) * 0.55 + Math.sin((time - shrug) * 29) * 0.45) : 0;
    const blink = Math.max(pulse(time, eyes - 0.75, eyes - 0.6), pulse(time, shrug - 0.13, shrug), pulse(time, STROLL + 0.2, STROLL + 0.33));
    const smug = over(time, eyes + 0.12, eyes + 0.35);
    const one: Act = {
      at: [out * (MARK[0] + Math.sin(ASLANT) * left), 0, MARK[1] - Math.cos(ASLANT) * left],
      facing: lerp(-out * ASLANT, turn * 0.55, over(time, STROLL - 0.5, STROLL + 0.1)),
      ...(time < PACING ? { gait: 'walk', since: STRIDE + time } : stopped < 0 ? { gait: 'stop', since: time - PACING } : { gait: 'stand', since: stopped }),
      free: 0, tuck: 0, crouch: 0,
      // Chest out, chin up.
      lean: -0.05, twist: 0,
      look: 0.1 * turn * over(time, eyes, eyes + 0.4), nod: -0.05 + 0.05 * chatter - 0.05 * smug,
      brow: over(time, eyes + 0.22, eyes + 0.4), lids: Math.max(blink, 0.36 * smug), smirk: smug * (talks ? 0.5 : 1), mouth: chatter * 0.75,
      eyes: 0.95 * side * over(time, eyes, eyes + 0.16),
      carry: 1, aloft: 0, lips: over(time, grab, grab + 0.3), fling: 0, biri: time > grab + 0.28 ? 'hand' : 'mouth', riding: 0,
    };
    if (time > grab + 0.32) {
      // Back a little first, then away with it.
      one.fling = over(time, flick - 0.02, flick + 0.12);
      one.twist = side * (0.2 * one.fling - 0.12 * pulse(time, grab + 0.32, flick + 0.06));
      one.lips *= 1 - over(time, flick + 0.5, flick + 0.9);
      if (time > flick + 0.07) one.biri = 'gone';
    }
    if (time < run) return one;

    // Off to the cart.
    const inwards = -out * (Math.PI / 2 - 0.12);
    const running = clamp((time - run) / (leap - run), 0, 1);
    const late = Math.min(0, time - leap);
    Object.assign(one, {
      at: [out * lerp(BACK[0], OFF[0], running), 0, lerp(BACK[1], OFF[1], running)], facing: inwards, gait: 'run', since: TOE - UP * (1 - running),
      // Down a little first, and then up with all he has.
      crouch: late < -PUSH ? DIP * over(late, -0.3, -PUSH) : DIP - (DIP + TIPTOE) * (1 + late / PUSH) ** 2,
      lean: 0, twist: 0, look: 0, nod: 0, brow: 0.5, lids: 0, smirk: 0.6, mouth: 0, eyes: 0, carry: 1 - running, lips: 0, fling: 0, biri: 'gone',
    } satisfies Partial<Act>);
    if (time < leap) return one;
    const up = clamp((time - leap) / AIRBORNE, 0, 1);
    const flies = up * AIRBORNE;
    const [x, y, z] = STAND;
    const high = pulse(up, 0, 1);
    const landing = time - land;
    const recovers = 1 - over(landing, GIVES + 0.04, 0.68);
    // As fast as he ran at first, and no longer sideways when he lands.
    const across = 1 - (1 - up) ** 1.4;
    // His toes leave the ground last, and his legs swing on for a moment.
    const toes = TIPTOE * (1 - over(up, 0, 0.15));
    Object.assign(one, {
      at: [lerp(out * OFF[0], x, across), up < 1 ? TIPTOE - toes + RISE * flies - (FALL * flies ** 2) / 2 : y, lerp(OFF[1], z, across)],
      facing: inwards * (1 - over(up, 0.15, 1)), ...(up < 1 ? { since: TOE + 0.16 * (1 - Math.exp(-flies / 0.16)) } : { gait: 'stand', since: landing }),
      // His knees come up, his feet reach for the planks, and he goes down deep when he has them.
      free: over(up, 0, 0.2), tuck: up < 1 ? over(up, 0, 0.45) * (1 - over(up, 0.6, 0.97)) : 0, crouch: up < 1 ? BENT * over(up, 0.6, 1) - toes : landing < GIVES ? BENT + LAND * landing * (1 - landing / (2 * GIVES)) : (BENT + GIVE) * recovers,
      lean: up < 1 ? 0.2 * over(up, 0, 0.3) - 0.25 * high : lerp(0.2, 0.45, over(landing, 0, 0.2)) * recovers, carry: 0, aloft: up < 1 ? over(up, 0, 0.38) : 1 - over(time, land + 0.35, land + 0.8), mouth: 0.8 * high, brow: 0.8, nod: -0.12 * high,
      // Behind his ear there is always one more.
      lips: over(time, land + 0.55, land + 0.8) * (1 - over(time, land + 1.0, land + 1.3)), biri: time > land + 0.85 ? 'mouth' : 'gone',
      riding: over(time, land + 0.85, land + RIDING),
    } satisfies Partial<Act>);
    return one;
  }

  /** Where the camera stands and what it looks at. Returns how wide it sees, in degrees. */
  function look(): number {
    const { film, face, grab, flick, plop, outcry, run, burns } = script!;
    const wide = innerWidth > innerHeight;
    if (time >= run) {
      // From low down beside the oxen, so that he flies across the sky.
      const late = time - run;
      const [side, high, ahead] = act()?.at ?? STAND;
      at(4.35 - 0.12 * late, 0.8, 0.35 - 0.1 * late, eye);
      // The numbers of a countdown are in the middle.
      at(lerp(0.95, out * side, 0.45), 1.3 + 0.42 * high, lerp(-2.75, ahead, 0.4) + (film === 'quick' && wide ? 1.3 : 0), aim);
      return wide ? 48 : 68;
    }
    if (time > flick + 0.13) {
      hosts.glass(tip);
      hosts.face(spot);
      // Across the table, from the side of the road.
      const front = spot.clone().sub(tip).setY(0).normalize();
      const rest = tip.clone().addScaledVector(front, -0.98).add(goal.set(front.z, 0, -front.x).multiplyScalar(0.34));
      rest.y += 0.36;
      (burns ? hosts.lap : hosts.glass)(goal);
      const share = clamp((time - flick - 0.13) / (plop - flick - 0.13), 0, 1);
      flown(Math.max(0, share - 0.09), eye).y += 0.05;
      flown(Math.min(1, share + 0.2), aim);
      const brake = over(share, 0.62, 1);
      eye.lerp(rest, brake);
      if (time > plop) aim.lerp(spot.setY(spot.y - 0.07), (burns ? 0.75 : 1) * over(time, plop + (burns ? 0 : 0.28), outcry + 0.12));
      return wide ? 46 : 62;
    }
    if (time > STROLL - 0.55) {
      // Before him, a little towards the cart, so that he has to look past the camera to see who is talking.
      const { facing, at: [x, , z] } = act()!;
      const way = facing - 0.2 * mamaSide();
      const close = Number(time > face) * (1 - over(time, grab + 0.05, flick - 0.02));
      const far = lerp(2.5, 1.1, close) - 0.05 * clamp(time - face, 0, grab - face) * close;
      at(out * (x + Math.sin(way) * far), lerp(1.42, 1.6, close), z + Math.cos(way) * far, eye);
      at(out * x, lerp(1.27, 1.56, close), z, aim);
      return lerp(wide ? 36 : 56, wide ? 29 : 40, close);
    }
    // Behind the cart with the name on it, as he strolls past; not straight behind, where another one may stand.
    at(wide ? 3.1 : 3.4, 1.5, (wide ? -9.3 : -10.6) + 0.14 * time, eye);
    at(0.8 + 0.12 * time, wide ? 1.18 : 1.3, -4.2, aim);
    return wide ? 42 : 62;
  }

  return {
    object: stump,
    isOn: () => !!script,
    /** Whether a race against the computer has to wait. */
    holds: () => !!script && time < script.free,
    act,
    end,
    /** What মামা is up to in the film. */
    antic(): Antic {
      if (!script || time < script.plop || time > script.land) return 'none';
      return script.burns ? 'fire' : time < script.outcry ? 'stare' : 'shock';
    },
    /** `quick` when the countdown is already on. Without anybody at the mike, or for whoever wants less motion, there is only the leap. */
    begin(quick = false) {
      const whole = !quick && !shown && (times < OFTEN || last !== today()) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      const [tease, outcry] = (['tease', 'tea'] as const).map((moment) => (whole ? mama.cast(moment) : null));
      const jokes = tease && outcry && { tease, outcry };
      const [shrugs, shout] = [any(SHRUG), any(SHOUT)];
      const shrug = 0.2 + (tease?.seconds ?? 0) + 0.15;
      const grab = shrug + shrugs[2] - 0.9;
      const flick = grab + 0.45;
      const plop = flick + 0.1 + FLIGHT;
      const run = jokes ? plop + (jokes.outcry.i === 1 ? 1.55 : 1.35) : 0;
      const land = run + UP + AIRBORNE;
      const never = Infinity;
      script = {
        film: jokes ? 'whole' : quick ? 'quick' : 'leap',
        ...(jokes ? { tease: 0.2, face: Math.max(STROLL + 0.1, shrug - 1.25), eyes: shrug - 0.7, shrug, grab, flick, plop, outcry: plop + 0.4 } : { tease: never, face: never, eyes: never, shrug: never, grab: never, flick: never, plop: never, outcry: never }),
        run, leap: run + UP, land, free: land + (quick ? AT_ONCE : SETTLED), behind: land + (quick ? SOON : BEHIND), shrugs, shout, jokes, burns: outcry?.i === 1,
      };
      [time, was, owed] = [0, -1, 0];
      strip.hidden = quick;
      strip.classList.toggle('short', !jokes);
      document.documentElement.classList.toggle('filming', !quick);
    },
    /** Call every frame before the carts are drawn. `ember` is where his biri burns, `side` 1 when the cart stands to the left of the middle of the road, and `height` that of the ground. */
    update(view: CartState, side: number, height: number, ember: (out: THREE.Vector3) => THREE.Vector3, dt: number) {
      if (!script) return;
      [cart, out, ground] = [view, side, height];
      was = time;
      time += dt;
      const { film, tease, shrug, face, flick, plop, outcry, run, leap, land, shrugs, shout, jokes, burns } = script;
      if (now(tease)) mama.tell(jokes!.tease);
      if (now(shrug)) voices.quip(...shrugs);
      if (now(outcry)) mama.tell(jokes!.outcry);
      // Under his sandals.
      const going = act();
      if ((jokes && STEPS.some(now)) || STRIDES.some((after) => now(run + after))) sound.stunt('slap', at(out * going!.at[0], 0, going!.at[2]));
      // He blows out what he has drawn in, towards whoever is talking.
      if (time > face - 0.6 && time < face + 0.1) {
        for (owed += dt * 30; owed >= 1; owed--) {
          const [x, , z] = going!.at;
          const [way, far] = [going!.facing + 0.75 * mamaSide(), 0.16 + 0.5 * Math.random()];
          dust.smoke(at(out * (x + Math.sin(way) * far) + (Math.random() - 0.5) * far * 0.4, 1.53 + (Math.random() - 0.4) * far * 0.4, z + Math.cos(way) * far, tip), 2.4);
        }
      }
      if (now(flick + 0.07)) {
        ember(hand);
        sound.stunt('flick', hand);
        stump.visible = true;
        owed = 0;
      }
      if (stump.visible) {
        (burns ? hosts.lap : hosts.glass)(goal);
        const share = clamp((time - flick - 0.07) / (plop - flick - 0.07), 0, 1);
        flown(share, stump.position);
        stump.rotation.set(time * 15, 0.6, time * 4);
        for (owed += dt * 16; owed >= 1; owed--) dust.smoke(stump.position);
        if (share === 1) {
          stump.visible = false;
          sound.stunt(burns ? 'sizzle' : 'plop', goal);
          if (!burns) dust.splash(goal);
        }
      }
      if (time > plop && time < plop + 1.6 && Math.random() < dt * 30) dust.smoke((burns ? hosts.lap : hosts.glass)(tip).add(goal.set(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(burns ? 0.25 : 0.04)));
      // In a countdown somebody else is speaking.
      if (now(leap - 0.1) && film !== 'quick') voices.quip(...shout, true);
      if (now(land)) {
        if (jokes) localStorage.setItem('film', `${++times} ${(last = today())}`);
        shown ||= !!jokes;
        landed(out, film);
      }
      if (time > land + RIDING) end();
    },
    /** Moves the camera, which already stands where the race wants it. */
    film(camera: THREE.PerspectiveCamera) {
      if (!script) return;
      own.from.copy(camera.position);
      own.way.copy(camera.quaternion);
      own.fov = camera.fov;
      camera.fov = look();
      camera.position.copy(eye);
      camera.lookAt(aim);
      // Round the outside of the cart into the race.
      const gone = over(time, script.free - 0.1, script.behind);
      if (gone > 0) {
        const middle = at(0, 0, -1.6, aim);
        const [near, far] = [camera.position, own.from].map((p) => ({ round: Math.atan2(p.x - middle.x, p.z - middle.z), away: Math.hypot(p.x - middle.x, p.z - middle.z), high: p.y }));
        const sweep = out * THREE.MathUtils.euclideanModulo(out * (far.round - near.round), 2 * Math.PI);
        // Close to the cart at first, as there may be a fence.
        const [round, away] = [near.round + sweep * gone, lerp(near.away, far.away, gone ** 2)];
        camera.position.set(middle.x + Math.sin(round) * away, lerp(near.high, far.high, gone), middle.z + Math.cos(round) * away);
        camera.lookAt(at(lerp(0.6, 0, gone), 1.2, lerp(-2.75, 5, gone), aim));
        camera.quaternion.slerp(own.way, over(gone, 0.55, 1));
        camera.fov = lerp(camera.fov, own.fov, gone);
      }
      camera.updateProjectionMatrix();
      // The speech bubbles are hung up before the picture is drawn.
      camera.updateMatrixWorld();
    },
  };
}
