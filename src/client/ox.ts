// One ox: the gait it goes in, when its hooves come down, and what mud, reins, sticks and tiredness do to its body.
import * as THREE from 'three';
import { bone } from './shapes.ts';

const { smoothstep, clamp } = THREE.MathUtils;

interface Gait {
  /** How far a stride goes, in metres, when the hooves stay where they came down. */
  stride: number;
  /** When each hoof comes down, in shares of a stride: left hind, right hind, left front, right front. */
  land: readonly number[];
}

/** From slow to fast. Galloping cattle land hind, hind, front, front, and then fly. */
export const GAITS = {
  walk: { stride: 1.48, land: [0, 0.5, 0.23, 0.73] },
  trot: { stride: 2.09, land: [0, 0.5, 0.51, 0.01] },
  stretch: { stride: 2.61, land: [0, 0.5, 0.52, 0.02] },
  canter: { stride: 3.86, land: [0, 0.15, 0.33, 0.5] },
  gallop: { stride: 5.27, land: [0, 0.11, 0.34, 0.47] },
} as const satisfies Record<string, Gait>;
type Name = keyof typeof GAITS;
const NAMES = Object.keys(GAITS) as Name[];

/** No ox moves its legs faster than this, in strides per second. */
const QUICKEST = 2.6;
/** Where each hoof comes down, from the middle of the ox: to its left, and ahead. */
export const HOOVES: readonly (readonly [left: number, ahead: number])[] = [[0.2, 0.05], [-0.2, 0.05], [0.2, 1], [-0.2, 1]];

/** How much of each gait there is at a speed in m/s. The shares add up to 1. */
export function gaitsAt(pace: number, running: boolean): Record<Name, number> {
  const [trotting, long, flat] = [smoothstep(pace, 1.6, 2.8), smoothstep(pace, 2.8, 4.6), smoothstep(pace, 7.6, 11)];
  const slow = running ? 0 : 1;
  return {
    walk: slow * (1 - trotting), trot: slow * trotting * (1 - long), stretch: slow * trotting * long,
    canter: (1 - slow) * (1 - flat), gallop: (1 - slow) * flat,
  };
}

/** What an ox is asked to do, and how it feels. */
export interface Drive {
  /** Its own speed over the ground, in m/s; negative backwards. */
  pace: number;
  /** Speed gained per second. */
  push: number;
  /** -1 (left) .. 1 (right). */
  turn: number;
  urge: boolean;
  winded: boolean;
  stamina: number;
  /** How deep it stands in mud or water, 0..1. */
  mud: number;
  /** How fast it is being pushed to its left, in m/s. */
  shoved: number;
  /** 1 for a winner at the finish. */
  joy: number;
  /** The height of the ground it runs on, in metres. */
  floor: number;
}

/** Brings a model to life. `mirrored` makes it the other one of a pair: it leads with the other leg. */
export function createOx(body: THREE.Object3D, clips: THREE.AnimationClip[], mirrored: boolean) {
  const object = new THREE.Group();
  object.add(body);
  const way = mirrored ? -1 : 1;
  object.scale.x = way;
  const mixer = new THREE.AnimationMixer(body);
  const play = (name: string) => mixer.clipAction(THREE.AnimationClip.findByName(clips, name)!).play();
  const idle = play('idle');
  idle.time = mirrored ? 1.3 : 0;
  const actions = NAMES.map((name) => {
    const action = play(name);
    // Their time is set by hand, so that every gait is always at the same point of the stride.
    action.timeScale = 0;
    return { name, gait: GAITS[name] as Gait, action, share: 0 };
  });
  const joint = (name: string) => {
    const found = bone(body, name);
    return { joint: found, raised: found.quaternion.clone() };
  };
  // The bones before these also carry the front legs.
  const neck = ['DEF-spine009', 'DEF-spine010'].map(joint);
  const tail = joint('DEF-tail_');
  const withers = bone(body, 'DEF-spine008');
  const ribs = ['DEF-breastL', 'DEF-breastR'].map((name) => bone(body, name));
  const landed: number[] = [];
  /** Whether a point of the stride has been passed in the last step. */
  const passed = (at: number, step: number) => (((at - phase) % 1) + 1) % 1 < step;

  let running = false;
  /** Where it is in its stride, 0..1. The left hind hoof comes down at 0. */
  let phase = mirrored ? 0.13 : 0;
  let time = mirrored ? 40 : 0;
  let breath = 0;
  let still = true;
  let [droop, brace, lean, look, glad, stagger, footing] = [0, 0, 0, 0, 0, 0, 0];

  return {
    object,
    muzzle: bone(body, 'DEF-spine012'),
    /** Where things hang on its neck. */
    neck: neck[1].joint,
    /** 1 when the stick has just landed on it, and fades. */
    kick: 0,
    /** 1 when it has just breathed out, -1 in; and how worn out it is, 0..1. */
    air: 0,
    tired: 0,
    /** The top of its shoulders, on which the yoke lies. */
    withers: (out: THREE.Vector3) => withers.getWorldPosition(out),
    /** Returns the hooves that have just come down, by their places in HOOVES. The list is used again next time. */
    update(dt: number, { pace, push, turn, urge, winded, stamina, mud, shoved, joy, floor }: Drive): readonly number[] {
      time += dt;
      const speed = Math.abs(pace);
      const soon = (rate: number) => 1 - Math.exp(-rate * dt);
      // Once they run they keep running for a while, or they would change their step all the time.
      if (speed > 5.8 || (urge && speed > 4)) running = true;
      else if (speed < (urge ? 3.4 : 5)) running = false;
      const standing = 1 - smoothstep(speed, 0.1, 0.8);
      // An ox leaps away with its hind legs.
      if (still && speed > 2) phase = mirrored ? 0.97 : 0.92;
      still = speed < 0.3;

      const wanted = gaitsAt(speed, running);
      let [length, moving, most] = [0, 0, actions[0]];
      for (const one of actions) {
        one.share += (wanted[one.name] * (1 - standing) - one.share) * soon(10);
        // What nobody would see is not worked out.
        if (one.share < 0.005) one.share = 0;
        length += one.share * one.gait.stride;
        moving += one.share;
        if (one.share > most.share) most = one;
      }
      const stride = length / Math.max(moving, 0.01) || GAITS.walk.stride;
      const step = Math.min(speed / Math.max(stride, 1), QUICKEST) * dt;
      landed.length = 0;
      if (pace > 0.3) most.gait.land.forEach((at, hoof) => passed(at, step) && landed.push(hoof));
      const [blown, drawn] = [passed(0.36, step), passed(0.8, step)];
      phase = (((phase + step * Math.sign(pace)) % 1) + 1) % 1;

      idle.setEffectiveWeight(1 - moving);
      for (const { action, share } of actions) {
        action.setEffectiveWeight(share);
        action.time = phase * action.getClip().duration;
      }
      // The mixer skips bones that did not move, so what was added last time has to be taken off first.
      for (const { joint, raised } of [...neck, tail]) joint.quaternion.copy(raised);
      mixer.update(dt);

      const run = actions[3].share + actions[4].share;
      const tired = winded ? 1 : smoothstep(1 - stamina, 0.55, 1) * 0.5;
      droop += (tired * 0.27 - droop) * soon(3.5);
      // At a run they breathe once with every stride. Worn out, they pant.
      const before = Math.floor(breath);
      breath += dt * (0.9 + 4 * tired);
      const [panted, galloping] = [Math.floor(breath) - before, run > 0.5];
      this.air = galloping ? Number(blown) - Number(drawn) : panted ? (Math.floor(breath) % 2 ? 1 : -1) : 0;
      this.tired = tired;
      const air = Math.sin((galloping ? phase * 2 : breath) * Math.PI);
      for (const rib of ribs) rib.scale.setScalar(1 + (0.03 + 0.09 * Math.max(tired, run * 0.4)) * air);

      glad += (joy - glad) * soon(7);
      look += (turn - look) * soon(8);
      const heave = Math.sin(phase * Math.PI * 2) * mud * moving;
      for (const { joint, raised } of neck) {
        raised.copy(joint.quaternion);
        // Winners toss their heads, tired ones pant with theirs, and in the mud every step is pulled with the neck.
        joint.rotateX(droop - this.kick * 0.12 - glad * (0.05 + 0.1 * Math.sin(time * 6 + way)) + tired * 0.025 * Math.sin(breath * Math.PI) * (1 - run) + heave * 0.07);
        // They look where the reins pull them.
        joint.rotateZ(look * 0.2 * way);
      }
      tail.raised.copy(tail.joint.quaternion);
      // Flies are only driven away while there is time for it.
      const flies = Math.max(0, Math.sin(time * 0.43)) ** 3 * Math.sin(time * 5.2) * 0.5 * (1 - run);
      tail.joint.rotateZ(Math.sin(this.kick * 9) * this.kick * 0.9 + flies);
      this.kick = Math.max(0, this.kick - dt * 1.9);

      // They put their shoulders into it to pull, and sit back to hold the cart.
      brace += (clamp(push * 0.016, -0.1, 0.07) - brace) * soon(9);
      lean += (clamp((look * speed) / 12, -1, 1) * 0.1 - lean) * soon(7);
      stagger += (clamp(shoved * -0.06, -0.16, 0.16) - stagger) * soon(14);
      object.rotation.x = brace - this.kick * 0.05 + heave * 0.035;
      object.rotation.z = lean + stagger;
      // Four legs feel little of a rut that a wheel falls into.
      footing += (floor - footing) * soon(8);
      object.position.y = footing + Math.sin(this.kick * Math.PI) * 0.07 - Math.abs(brace) * 0.35;
      return landed;
    },
  };
}
export type Ox = ReturnType<typeof createOx>;
