// The two at the mike, on a bamboo stage beside the start: মাইক মামা behind his table with his tea, and ফুলি, who came to see one driver only.
import * as THREE from 'three';
import type { Track } from '../sim/track.ts';
import type { Assets } from './assets.ts';
import { glow, hornMaterial, horns } from './fairground.ts';
import { createArm, createHinge } from './puppet.ts';
import { bar, box, merge, model, shape, type Vec } from './shapes.ts';
import { t } from './text.ts';
import { BAMBOO, FLAGS, MIKE_AT, solid } from './village.ts';
import { canvasTexture, FENCE_GAP, placesBeside } from './world.ts';

/** Who has the mike. */
export type Host = 'mama' | 'fuli';
/** How ফুলি feels. */
export type Mood = 'idle' | 'wave' | 'cheer' | 'worry' | 'hide' | 'sad';
/** What মামা does besides talking. */
export type Antic = 'none' | 'stare' | 'shock' | 'fire' | 'sulk';

/** From the ground to the planks, and to the top of the table, in metres. */
const FLOOR = 0.72;
const TABLE = FLOOR + 0.74;
/** Where they stand on it, to their left, up, and towards the road; and his glass of tea. */
const MAMA: Vec = [-0.55, FLOOR, -0.12];
const FULI: Vec = [0.82, FLOOR, 0.25];
const BESIDE: Vec = [0, 0, 0];
const GLASS: Vec = [-0.2, TABLE + 0.12, 0.6];
/** Nobody sees their faces from further away. */
const SEEN = 110;

const WOOD = 0x6b4a2e;
const [RED, YELLOW] = FLAGS;

/** Where both hands are and where the elbows point, how the body leans, turns and hops, and how the head is held. */
interface Pose {
  right: Vec;
  rightOut: Vec;
  left: Vec;
  leftOut: Vec;
  lean: number;
  sway: number;
  look: number;
  nod: number;
  tilt: number;
  hop: number;
}
const IDLE: Pose = {
  right: [0.03, 0.98, 0.2], rightOut: [-1, -0.7, -0.3], left: [-0.03, 1.01, 0.21], leftOut: [1, -0.7, -0.3],
  lean: 0, sway: 0, look: 0, nod: 0, tilt: 0, hop: 0,
};
type Numbers = { [K in keyof Pose as Pose[K] extends number ? K : never]: number };
const ANGLES = ['lean', 'sway', 'look', 'nod', 'tilt', 'hop'] as const satisfies readonly (keyof Numbers)[];
const HANDS = ['right', 'rightOut', 'left', 'leftOut'] as const;

/** A person who glides from one pose into the next. */
function createActor(name: 'mama' | 'fuli', { models, images }: Assets) {
  const object = models[name].scene;
  const skin = new THREE.MeshStandardMaterial({ map: images[name], roughness: 0.9, side: THREE.DoubleSide, vertexColors: true });
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = skin;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
    // White, only so that they can be drawn by the same shader as the drivers.
    const { count } = o.geometry.attributes.position;
    o.geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(count * 4).fill(255), 4, true));
  });
  const [right, left] = (['Right', 'Left'] as const).map((side) => createArm(object, side));
  const [chest, head] = ['Spine1', 'Head'].map((part) => createHinge(object, part));
  const now = structuredClone(IDLE);
  return {
    object,
    hand: right.hand,
    head: head.joint,
    /** `quick` is how fast they move, per second. */
    pose(wanted: Partial<Pose>, quick: number, dt: number) {
      const share = 1 - Math.exp(-quick * dt);
      const to = { ...IDLE, ...wanted };
      for (const key of ANGLES) now[key] += (to[key] - now[key]) * share;
      for (const key of HANDS) for (const i of [0, 1, 2]) now[key][i] += (to[key][i] - now[key][i]) * share;
      right.to(now.right, now.rightOut);
      left.to(now.left, now.leftOut);
      chest.turn(now.lean, now.look * 0.35, -now.sway);
      head.turn(now.nod, now.look * 0.65, -now.tilt);
      return now.hop;
    },
  };
}

/** Planks on bamboo legs, a cloth roof on four poles, a table with a cloth on it, and what a man with a mike needs. */
function stage(): THREE.Object3D {
  const [w, d] = [1.6, 1.12];
  const roof = [RED, 0xf4ead2, YELLOW, 0xf4ead2, RED].map((color, i) => {
    const sheet = new THREE.PlaneGeometry((2 * w + 0.3) / 5, 2 * d + 0.5, 1, 5).rotateX(-Math.PI / 2);
    const { position } = sheet.attributes;
    // It hangs through between front and back.
    for (let k = 0; k < position.count; k++) position.setY(k, 0.11 * position.getZ(k) - 0.13 * (1 - (position.getZ(k) / (d + 0.25)) ** 2));
    sheet.computeVertexNormals();
    return shape(sheet, color, { at: [(i - 2) * ((2 * w + 0.3) / 5), 3.12, 0] });
  });
  const fringe = Array.from({ length: 13 }, (_, i) => {
    const x = (i - 6) * 0.27;
    const flag = new THREE.BufferGeometry().setFromPoints([[x - 0.135, 3.25, d + 0.25], [x, 3.0, d + 0.25], [x + 0.135, 3.25, d + 0.25]].map(([a, b, c]) => new THREE.Vector3(a, b, c)));
    flag.computeVertexNormals();
    return shape(flag, FLAGS[i % FLAGS.length]);
  });
  const cloth = new THREE.Mesh(merge([...roof, ...fringe]), hornMaterial);
  const corners = [[-w, d], [w, d], [-w, -d], [w, -d]] as const;
  const [x, , z] = MAMA;
  const things = model([
    ...corners.map(([a, b]) => bar([a, 0, b], [a, b > 0 ? 3.26 : 3.0, b], 0.05, BAMBOO)),
    ...[-0.55, 0.55].map((a) => bar([a, 0, d], [a, FLOOR, d], 0.045, BAMBOO)),
    ...Array.from({ length: 11 }, (_, i) => box([(i - 5) * 0.305, FLOOR - 0.035, 0], [0.285, 0.07, 2 * d + 0.16], i % 2 ? 0x8a6a42 : 0x7d5d39)),
    bar([-w - 0.1, FLOOR - 0.12, d], [w + 0.1, FLOOR - 0.12, d], 0.045, BAMBOO),
    bar([-w, FLOOR + 0.95, -d], [w, FLOOR + 0.95, -d], 0.035, BAMBOO),
    // The table, under a cloth that hangs down in front.
    box([x, TABLE - 0.02, z + 0.62], [1.2, 0.04, 0.56], 0x2f7f78),
    box([x, TABLE - 0.2, z + 0.9], [1.2, 0.36, 0.015], 0x2f7f78), box([x, TABLE - 0.37, z + 0.905], [1.2, 0.05, 0.015], YELLOW),
    ...[-0.55, 0.55].flatMap((a) => [0.4, 0.84].map((b) => box([x + a, (FLOOR + TABLE) / 2, z + b], [0.05, 0.72, 0.05], WOOD))),
    // An amplifier with its knobs, a little box of betel leaves, and the saucer.
    box([x - 0.33, TABLE + 0.09, z + 0.62], [0.36, 0.18, 0.26], 0x5b6670), box([x - 0.33, TABLE + 0.09, z + 0.752], [0.33, 0.15, 0.008], 0x23282d),
    ...[-0.43, -0.33, -0.23].map((a) => bar([x + a, TABLE + 0.07, z + 0.75], [x + a, TABLE + 0.07, z + 0.775], 0.018, 0xd8dcdf)),
    box([x - 0.42, TABLE + 0.125, z + 0.758], [0.05, 0.02, 0.006], 0xff5a36),
    box([x + 0.12, TABLE + 0.03, z + 0.56], [0.15, 0.06, 0.1], 0xb98a2f),
    bar([GLASS[0], TABLE, GLASS[2]], [GLASS[0], TABLE + 0.012, GLASS[2]], 0.05, 0xf1ede2, 0.07),
    bar([GLASS[0], TABLE + 0.012, GLASS[2]], [GLASS[0], TABLE + 0.085, GLASS[2]], 0.026, 0x9c4a17, 0.033),
    bar([GLASS[0], TABLE + 0.085, GLASS[2]], [GLASS[0], TABLE + 0.108, GLASS[2]], 0.034, 0xd9e2e0, 0.036),
  ]);
  const horn = new THREE.Mesh(merge(horns()), hornMaterial);
  horn.position.set(-w - 0.45, 0, -d + 0.2);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(2 * w, 0.6), new THREE.MeshStandardMaterial({
    roughness: 1,
    map: canvasTexture(1024, 192, (c) => {
      c.fillStyle = '#1f7a45';
      c.fillRect(0, 0, 1024, 192);
      c.fillStyle = '#ffc61a';
      for (const y of [0, 180]) c.fillRect(0, y, 1024, 12);
      c.font = '700 118px Atma, "Noto Sans Bengali", "Bangla Sangam MN", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#14331f';
      c.fillText(t('মাইক মামা ও ফুলি'), 516, 107);
      c.fillStyle = '#fff3d6';
      c.fillText(t('মাইক মামা ও ফুলি'), 511, 101);
    }),
  }));
  banner.position.set(0, FLOOR - 0.23, d + 0.1);
  const group = new THREE.Group();
  // The sun shines through the thin cloth, so their faces are not in the dark.
  group.add(cloth, horn, solid(things), solid(banner));
  return group;
}

export function createHosts(assets: Assets) {
  const object = new THREE.Group();
  const [mama, fuli] = (['mama', 'fuli'] as const).map((name) => createActor(name, assets));
  const mike = model([bar([0, -0.09, 0], [0, 0.07, 0], 0.013, 0x2b2b2e, 0.016), bar([0, 0.07, 0], [0, 0.125, 0], 0.026, 0xa9afb5, 0.03)]);
  const bulbs = glow([-1.1, 0, 1.1].map((x) => ({ at: [x, 2.92, 1.05] as Vec, color: 0xffd8a0, size: 0.95 })));
  object.add(stage(), mama.object, fuli.object, mike, bulbs);
  mama.object.position.set(...MAMA);
  fuli.object.position.set(...FULI);

  let time = 0;
  let here = '';
  /** ফুলি has left the stage, to ride along with her driver. */
  let away = false;
  let holder: Host = 'mama';
  /** Since when মামা has been at what he does now. */
  let since = 0;
  let was: Antic = 'none';
  const [palm, lips, spot] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const upwards = new THREE.Vector3(0, 1, 0);

  /** How far to the left somebody has to turn to see a place. */
  const turnTo = ([x, , z]: Vec, to: THREE.Vector3) => THREE.MathUtils.clamp(Math.atan2(to.x - x, to.z - z), -1.25, 1.25);

  return {
    object,
    /** Puts the stage on one side of a road, 1 for the right. Cheap to call when it is there. */
    settle(track: Track, side: number, heightAt?: (x: number, z: number) => number, night = false) {
      const now = `${track.road} ${side}`;
      if (now === here) return;
      here = now;
      const { x, z, turn } = placesBeside(track)(MIKE_AT.along, side * (track.wallDistance + FENCE_GAP + MIKE_AT.back));
      object.position.set(x, heightAt?.(x, z) ?? 0, z);
      object.rotation.y = turn;
      bulbs.visible = night;
      object.updateMatrixWorld(true);
    },
    /** Lets ফুলি stand somewhere else, like on a cart; null for her place on the stage. Cheap to call when she is there. */
    visit(seat: THREE.Object3D | null) {
      const at = seat ?? object;
      if (fuli.object.parent === at) return;
      away = !!seat;
      at.add(fuli.object);
      fuli.object.position.set(...(seat ? BESIDE : FULI));
    },
    /** Where his tea is, where he feels the heat, and his face. */
    glass: (out: THREE.Vector3) => object.localToWorld(out.set(...GLASS)),
    lap: (out: THREE.Vector3) => object.localToWorld(out.set(MAMA[0] + 0.05, FLOOR + 0.72, MAMA[2] + 0.2)),
    face: (out: THREE.Vector3) => object.localToWorld(out.set(MAMA[0], FLOOR + 1.5, MAMA[2] + 0.1)),
    /**
     * Call once per frame. `speaker` has the mike, `cart` is what they look at, `far` how many metres away the camera is, and `thrill` 0..1 how exciting the race is.
     */
    update(dt: number, { speaker, mood, antic, cart, far, thrill }: { speaker: Host | null; mood: Mood; antic: Antic; cart: { x: number; z: number }; far: number; thrill: number }) {
      time += dt;
      object.visible = far < SEEN;
      if (!object.visible && !away) return;
      if (antic !== was) [was, since] = [antic, time];
      if (speaker) holder = speaker;
      object.worldToLocal(spot.set(cart.x, object.position.y, cart.z));
      const beat = Math.sin(time * 7.3) * 0.5 + Math.sin(time * 4.1 + 1) * 0.5;
      const long = time - since;

      const says = speaker === 'mama';
      const sees = turnTo(MAMA, spot);
      const his: Partial<Pose> = {
        // One hand on the table, or drawing in the air what he says; the other holds the mike when he has it.
        right: holder === 'mama' ? [-0.06, 1.36, 0.21] : [-0.3, 0.86, 0.4], rightOut: [-0.8, -1, 0.05],
        left: says ? [0.34 + 0.1 * beat, 1.14 + 0.13 * Math.sin(time * 5.3), 0.4] : [0.3, 0.86, 0.42], leftOut: [0.7, -0.9, -0.3],
        lean: says ? 0.1 + 0.04 * beat : 0.05, sway: 0.03 * Math.sin(time * 1.1), look: sees * 0.8,
        nod: says ? 0.05 * beat : 0.03 * Math.sin(time * 0.9), tilt: says ? 0.06 * Math.sin(time * 3.1) : 0,
      };
      if (antic === 'sulk') Object.assign(his, { right: [0.13, 1.12, 0.21], rightOut: [-1, -0.7, 0], left: [-0.13, 1.15, 0.2], leftOut: [1, -0.7, 0], look: -0.9, nod: 0.12, tilt: 0.1 });
      // He looks into his glass, cannot believe it, and throws up his arms.
      if (antic === 'stare') Object.assign(his, { left: [0.27, 1.0, 0.42], look: 0.42, nod: 0.42, lean: 0.16 });
      if (antic === 'shock') Object.assign(his, { left: [0.5 + 0.05 * beat, 1.62 + 0.07 * beat, 0.24], leftOut: [1, -0.5, -0.1], lean: -0.1, look: sees, nod: -0.05, tilt: 0.12 * Math.sin(time * 9), hop: long < 0.5 ? 0.12 : 0 });
      if (antic === 'fire') {
        const [one, other] = [Math.max(0, Math.sin(time * 19)), Math.max(0, -Math.sin(time * 19))];
        Object.assign(his, { right: [-0.12, 0.84 + 0.2 * one, 0.26], left: [0.12, 0.84 + 0.2 * other, 0.26], lean: 0.32, look: 0, nod: 0.45, sway: 0.1 * Math.sin(time * 9.5), hop: 0.17 * Math.abs(Math.sin(time * 9.5)) });
      }
      mama.object.position.y = FLOOR + mama.pose(his, antic === 'none' || antic === 'sulk' ? 6 : 15, dt);

      const tells = speaker === 'fuli';
      const [lively, wave] = [mood === 'cheer' ? 1 : 0.35 + thrill * 0.5, Math.sin(time * 8.5)];
      // Next to him she has eyes for him, and for everybody who has to see it.
      const hers: Partial<Pose> = { look: away ? 0.3 + 0.5 * Math.sin(time * 0.9) : turnTo(FULI, spot), sway: 0.05 * Math.sin(time * (1.3 + thrill * 2)), nod: -0.03, tilt: 0.05 * Math.sin(time * 0.8) };
      if (mood === 'wave') Object.assign(hers, { right: [-0.42 + 0.11 * wave, 1.72, 0.14], rightOut: [-1, -0.4, 0], tilt: 0.09 });
      if (mood === 'cheer') Object.assign(hers, { right: [-0.3 + 0.07 * wave, 1.78, 0.08], rightOut: [-1, -0.2, 0], left: [0.3 + 0.07 * wave, 1.78, 0.08], leftOut: [1, -0.2, 0], lean: -0.06, nod: -0.14 });
      if (mood === 'worry') Object.assign(hers, { right: [-0.085, 1.34, 0.11], rightOut: [-0.5, -1, 0.35], left: [0.085, 1.34, 0.11], leftOut: [0.5, -1, 0.35], lean: 0.08, nod: 0.05 });
      if (mood === 'hide') {
        // She cannot look, and cannot stop looking either.
        const peeps = Math.sin(time * 1.9) > 0.35 ? 1 : 0;
        Object.assign(hers, { right: [-0.045, 1.425, 0.115], rightOut: [-0.6, -1, 0.3], left: [0.05 + 0.09 * peeps, 1.425 - 0.07 * peeps, 0.125], leftOut: [0.6, -1, 0.3], lean: 0.1, nod: 0.12 - 0.1 * peeps });
      }
      if (mood === 'sad') Object.assign(hers, { right: [-0.03, 1.49, 0.12], rightOut: [-0.7, -0.8, 0.4], left: [0.26, 0.96, 0.02], leftOut: [1, 0, -0.7], nod: 0.2, tilt: 0.12 });
      if (holder === 'fuli') Object.assign(hers, { right: [-0.045, 1.29, 0.16], rightOut: [-0.8, -1, 0.1] });
      if (tells) Object.assign(hers, { left: [0.36 + 0.05 * wave, 1.36 + 0.12 * Math.sin(time * 5.7), 0.36], leftOut: [0.8, -0.9, -0.1], lean: 0.05 + 0.03 * beat, nod: 0.04 * beat - 0.02 });
      const up = mood === 'cheer' ? Math.abs(Math.sin(time * 6.2)) * 0.16 : 0;
      fuli.object.position.y = (away ? 0 : FLOOR) + up + fuli.pose(hers, 5 + 4 * lively, dt);

      // The mike points at the mouth of whoever holds it.
      const actor = holder === 'mama' ? mama : fuli;
      object.updateMatrixWorld(true);
      object.worldToLocal(actor.hand.localToWorld(palm.set(-0.075, 0, 0)));
      object.worldToLocal(actor.head.localToWorld(lips.set(0, holder === 'mama' ? 0.035 : 0.0, 0.13)));
      mike.position.copy(palm);
      mike.quaternion.setFromUnitVectors(upwards, lips.sub(palm).normalize());
    },
  };
}
