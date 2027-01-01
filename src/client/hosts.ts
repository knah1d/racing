// The two at the mike, on a bamboo stage beside the start: মাইক মামা behind his table with his tea, and ফুলি, who came to see one driver only.
import * as THREE from 'three';
import type { Track } from '../sim/track.ts';
import type { Assets } from './assets.ts';
import { glow, hornMaterial, horns } from './fairground.ts';
import { createArm, createDrape, createHinge, createLeg, createMoves, stands } from './puppet.ts';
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
/** The camera sees nothing of their faces from further away, and not even their shadows when it has left them so far behind. */
const [SEEN, BEHIND] = [110, 14];

const WOOD = 0x6b4a2e;
const [RED, YELLOW] = FLAGS;
const UPWARDS = new THREE.Vector3(0, 1, 0);

/** What real people were captured doing for them. */
type Move = 'idle' | 'talk' | 'argue' | 'sulk' | 'hair' | 'wave' | 'cheer' | 'sad';

/**
 * What they are captured in, and what is done on top of it: where both hands are, seen from the feet or, with `near`, from the lips, where the elbows point and how far the hands really go there;
 * where the fingers point and the palms look, and how `flat` they are laid that way; how the body turns, leans and hops, how the head is held, and the face: how far the mouth is drawn into a smile, or down below 0, how far the brows are up, all of them or only their inner ends, and how far the mouth is open.
 */
interface Pose {
  move: Move;
  right: Vec;
  rightOut: Vec;
  left: Vec;
  leftOut: Vec;
  rightTo: Vec;
  rightPalm: Vec;
  leftTo: Vec;
  leftPalm: Vec;
  mine: number;
  other: number;
  near: number;
  flat: number;
  turn: number;
  lean: number;
  sway: number;
  look: number;
  nod: number;
  tilt: number;
  hop: number;
  smile: number;
  brows: number;
  pity: number;
  mouth: number;
}
const IDLE: Pose = {
  move: 'idle', right: [-0.1, 1.2, 0.2], rightOut: [-1, -0.7, -0.3], left: [0.1, 1.2, 0.2], leftOut: [1, -0.7, -0.3],
  rightTo: [0, 1, 0], rightPalm: [1, 0, 0], leftTo: [0, 1, 0], leftPalm: [-1, 0, 0], mine: 0, other: 0, near: 0, flat: 0,
  turn: 0, lean: 0, sway: 0, look: 0, nod: 0, tilt: 0, hop: 0, smile: 0.25, brows: 0, pity: 0, mouth: 0,
};
const SHARES = ['mine', 'other', 'flat', 'turn', 'lean', 'sway', 'look', 'nod', 'tilt', 'hop', 'smile', 'brows', 'pity', 'mouth'] as const satisfies readonly (keyof Pose)[];
const HANDS = { mine: ['right', 'rightOut'], other: ['left', 'leftOut'], flat: ['rightTo', 'rightPalm', 'leftTo', 'leftPalm'] } as const;
/** From one captured move into the next, in seconds. */
const SLIDE = 0.35;

/** Moves one number of a pose, or of a place in it, towards where it should be: slowly at first, then faster, and slowly again at the end. `pace` keeps how fast it goes. */
function glide<K extends string | number>(now: Record<K, number>, pace: Record<K, number>, key: K, to: number, quick: number, dt: number): void {
  const pull = 2 * quick;
  const x = pull * dt;
  const left = 1 / (1 + x + 0.48 * x ** 2 + 0.235 * x ** 3);
  const far = now[key] - to;
  const step = (pace[key] + pull * far) * dt;
  pace[key] = (pace[key] - pull * step) * left;
  now[key] = to + (far + step) * left;
}
/** Where a mike runs through the right fist, in the space of that hand, and which way it points; and the lips, in the space of the head. */
const HOLDS = {
  mama: { grip: [0.0741, 0.0238, -0.0042], way: [0.0106, -0.2159, 0.9764], lips: [0.0439, 0.1077, 0] },
  fuli: { grip: [0.0759, 0.0256, -0.0073], way: [0.0322, -0.1547, 0.9874], lips: [0.0396, 0.1002, 0] },
} as const satisfies Record<Host, Record<string, Vec>>;

/** A person who glides from one pose into the next. */
function createActor(name: Host, { models, images }: Assets) {
  const object = models[name].scene;
  const skin = new THREE.MeshStandardMaterial({ map: images[name], roughness: 0.9, side: THREE.DoubleSide, vertexColors: true });
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = skin;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });
  const sides = ['Right', 'Left'] as const;
  const moves = createMoves(object, models[name].animations);
  const [right, left] = sides.map((side) => createArm(object, side));
  const [chest, head, jaw] = ['Spine1', 'Head', 'Jaw'].map((part) => createHinge(object, part));
  const [sight, lids, brows, tails, corners] = ['Sight', 'Lid', 'Brow', 'BrowOut', 'Smile'].map((part) => sides.map((side) => createHinge(object, side + part)));
  const drape = createDrape(object, sides.map((side) => createLeg(object, side)));
  const { grip, way, lips } = HOLDS[name];
  const [fist, along, mouth] = [grip, way, lips].map((v) => new THREE.Vector3(...v));
  along.normalize();
  const [at, from, to, turned, swing, undo] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  /** Where the lips are now, in `to`. */
  const findLips = () => {
    stands(head.joint, object, at, turned);
    return to.copy(mouth).applyQuaternion(turned).add(at);
  };
  const [now, pace] = [structuredClone(IDLE), structuredClone(IDLE)];
  for (const key of SHARES) pace[key] = 0;
  /** `near`, for the right hand and the left. */
  const [close, closing] = [[0, 0], [0, 0]];
  let [doing, before]: { move: Move; since: number }[] = [{ move: 'idle', since: Math.random() * 5 }, { move: 'idle', since: 0 }];
  let slid = 1;
  let closed = -1;
  let time = 0;
  let blink = 1;
  return {
    object,
    seconds: moves.seconds,
    /** Puts a mike into the right hand. */
    take(mike: THREE.Object3D) {
      if (mike.parent === right.hand) return;
      right.hand.add(mike);
      mike.position.copy(fist);
      mike.quaternion.setFromUnitVectors(UPWARDS, along);
    },
    /** `quick` is how fast they move, per second, and `holds` whether the mike is in this hand. Returns how high they hop. */
    pose(wanted: Partial<Pose>, quick: number, holds: boolean, dt: number) {
      time += dt;
      const next = { ...IDLE, ...wanted };
      // A hand that is not needed yet is wherever it is needed next, and one that has let go does not wander off.
      for (const needed of ['mine', 'other', 'flat'] as const) for (const key of HANDS[needed]) for (const i of [0, 1, 2]) {
        const to = (wanted[key] ?? now[key])[i];
        if (now[needed] < 0.02) [now[key][i], pace[key][i]] = [to, 0];
        else glide(now[key], pace[key], i, to, quick, dt);
      }
      [now.mine, now.other].forEach((needed, i) => {
        const to = wanted[i ? 'left' : 'right'] ? next.near : close[i];
        if (needed < 0.02) [close[i], closing[i]] = [to, 0];
        else glide(close, closing, i, to, quick, dt);
      });
      for (const key of SHARES) glide(now, pace, key, next[key], key === 'mouth' ? 14 : quick, dt);
      if (slid === 1 && next.move !== doing.move) [before, doing, slid] = [doing, { move: next.move, since: 0 }, 0];
      slid = Math.min(1, slid + dt / SLIDE);
      for (const one of [before, doing]) one.since += dt;
      if (slid < 1) moves.play(before.move, before.since);
      moves.play(doing.move, doing.since, THREE.MathUtils.smoothstep(slid, 0, 1));
      if (closed !== Number(holds)) {
        closed = THREE.MathUtils.clamp(closed + (holds ? dt : -dt) * 5, 0, 1);
        moves.play('open', 0);
        moves.play('grip', 0, closed);
      }

      object.rotation.y = now.turn;
      chest.more(now.lean, now.look * 0.35, -now.sway);
      head.more(now.nod, now.look * 0.65, -now.tilt);
      findLips();
      const place = ([x, y, z]: Vec, near: number): Vec => [x + near * to.x, y + near * to.y, z + near * to.z];
      if (now.mine > 0.01) right.to(place(now.right, close[0]), now.rightOut, now.mine);
      if (now.other > 0.01) left.to(place(now.left, close[1]), now.leftOut, now.other);
      if (!holds) right.lay(now.rightTo, now.rightPalm, now.flat * now.mine);
      left.lay(now.leftTo, now.leftPalm, now.flat * now.other);
      if (holds) {
        // The wrist turns until the mike points at the mouth, unless it is far away from there.
        stands(right.hand, object, at, turned);
        to.sub(at).sub(from.copy(fist).applyQuaternion(turned));
        const aims = 1 - THREE.MathUtils.smoothstep(to.length(), 0.42, 0.6);
        undo.copy(turned).multiply(swing.copy(right.hand.quaternion).invert()).invert();
        swing.setFromUnitVectors(from.copy(along).applyQuaternion(turned), to.normalize());
        right.hand.quaternion.slerp(undo.multiply(swing).multiply(turned), aims);
      }
      drape();

      if (time > blink + 0.15) blink = time + 1.2 + Math.random() * 4;
      const shut = time > blink ? Math.sin((Math.PI * (time - blink)) / 0.15) : 0;
      for (const lid of lids) lid.move(0, -0.0085 * shut + 0.001 * now.brows, 0.001 * shut);
      for (const eye of sight) eye.turn(0.1 * now.nod, 0.22 * now.look, 0);
      for (const brow of brows) brow.move(0, 0.006 * now.brows + 0.006 * now.pity, 0);
      for (const tail of tails) tail.move(0, 0.006 * now.brows - 0.002 * now.pity, 0);
      corners.forEach((corner, i) => corner.move((i ? 1 : -1) * 0.003 * now.smile, 0.0032 * now.smile, -0.001 * Math.max(0, now.smile)));
      jaw.turn(0.16 * now.mouth, 0, 0);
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
  const people = new THREE.Group();
  people.add(mama.object, fuli.object);
  object.add(stage(), people, bulbs);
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
  /** Since when ফুলি feels like this. */
  let moved = 0;
  let felt: Mood = 'idle';
  /** Who has just been speaking, and how often somebody has begun to. */
  let last: Host | null = null;
  let told = 0;
  const [spot, ahead] = [new THREE.Vector3(), new THREE.Vector3()];

  /** How far to the left somebody has to turn to see a place. */
  const turnTo = ([x, , z]: Vec, to: THREE.Vector3) => THREE.MathUtils.clamp(Math.atan2(to.x - x, to.z - z), -1.25, 1.25);

  return {
    object,
    /** Puts the stage on one side of a road, 1 for the right. Cheap to call when it is there. */
    settle(track: Track, side: number, heightAt?: (x: number, z: number) => number, night = false) {
      const now = `${track.road} ${track.field?.more} ${side}`;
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
      const at = seat ?? people;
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
     * Call once per frame. `speaker` has the mike, `cart` is what they look at, `camera` who looks at them, and `thrill` 0..1 how exciting the race is.
     */
    update(dt: number, { speaker, mood, antic, cart, camera, thrill }: { speaker: Host | null; mood: Mood; antic: Antic; cart: { x: number; z: number }; camera: THREE.Camera; thrill: number }) {
      time += dt;
      spot.copy(object.position).sub(camera.position);
      object.visible = spot.length() < SEEN && spot.dot(camera.getWorldDirection(ahead)) > -BEHIND;
      // While nobody can see them their joints need not be worked out.
      if (!object.visible) people.removeFromParent();
      else if (!people.parent) object.add(people);
      if (!object.visible && !away) return;
      if (antic !== was) [was, since] = [antic, time];
      if (speaker) holder = speaker;
      object.worldToLocal(spot.set(cart.x, object.position.y, cart.z));
      const beat = Math.sin(time * 7.3) * 0.5 + Math.sin(time * 4.1 + 1) * 0.5;
      const long = time - since;
      if (mood !== felt) [felt, moved] = [mood, time];
      if (speaker && speaker !== last) told++;
      last = speaker;
      const chatter = Math.max(0, Math.sin(time * 17) * 0.55 + Math.sin(time * 29) * 0.45) * (0.8 + 0.2 * Math.sin(time * 3.7));

      const says = speaker === 'mama';
      const sees = turnTo(MAMA, spot);
      // He talks with his whole body, but one hand holds the mike.
      const his: Partial<Pose> = {
        move: says ? (told % 2 ? 'talk' : 'argue') : 'idle', right: [-0.1, -0.13, 0.075], rightOut: [-0.75, -1, 0.05], mine: Number(holder === 'mama'), near: 1,
        turn: sees * 0.55, lean: says ? 0.03 : 0, look: sees * 0.35, nod: says ? 0.04 * beat : 0, smile: says ? 0.8 : 0.4, brows: says ? 0.4 + 0.5 * beat : 0, mouth: says ? chatter : 0,
      };
      if (antic === 'sulk') Object.assign(his, { move: 'sulk', mine: 0, turn: -0.45, lean: 0, look: 0, nod: 0, smile: -0.9, brows: -0.7, mouth: 0 } satisfies Partial<Pose>);
      // He looks into his glass, cannot believe it, and claps his hand to his head.
      if (antic === 'stare') Object.assign(his, { move: 'argue', right: [-0.2, -0.37, 0.15], turn: 0, look: 0.42, nod: 0.42, lean: 0.16, smile: -0.2, brows: 1, mouth: 0.35 } satisfies Partial<Pose>);
      if (antic === 'shock') Object.assign(his, { left: [0.13, 0.135, -0.08], leftOut: [1, 0.1, -0.7], leftTo: [-1, 0.35, 0], leftPalm: [-0.35, -1, 0], other: 1, flat: 1, lean: -0.05, nod: -0.05, tilt: 0.08 * Math.sin(time * 9), hop: long < 0.5 ? 0.12 : 0, smile: -0.3, brows: 1, mouth: 0.4 + 0.6 * chatter } satisfies Partial<Pose>);
      if (antic === 'fire') {
        const [one, other] = [Math.max(0, Math.sin(time * 19)), Math.max(0, -Math.sin(time * 19))];
        Object.assign(his, { move: 'idle', right: [-0.12, 0.84 + 0.2 * one, 0.3], left: [0.12, 0.84 + 0.2 * other, 0.3], mine: 1, other: 1, near: 0, turn: 0, lean: 0.32, look: 0, nod: 0.35, sway: 0.1 * Math.sin(time * 9.5), hop: 0.17 * Math.abs(Math.sin(time * 9.5)), smile: -0.4, brows: 1, mouth: 0.5 + 0.5 * chatter } satisfies Partial<Pose>);
      }
      mama.object.position.y = FLOOR + mama.pose(his, antic === 'none' || antic === 'sulk' ? 6 : 11, holder === 'mama', dt);

      const tells = speaker === 'fuli';
      // Next to him she has eyes for him, and for everybody who has to see it.
      const hers: Partial<Pose> = { ...(away ? { look: 0.3 + 0.5 * Math.sin(time * 0.9) } : { turn: turnTo(FULI, spot) * 0.55, look: turnTo(FULI, spot) * 0.4 }), tilt: 0.05 * Math.sin(time * 0.8), smile: 0.6 };
      if (mood === 'idle' || mood === 'wave') {
        // Now and then she puts her hair in order, as he might look.
        const turns = (time - moved) % 15;
        const waves = mood === 'wave' && turns < fuli.seconds('wave') - SLIDE;
        const hair = holder !== 'fuli' && turns > 9 && turns < 9 + fuli.seconds('hair') - SLIDE;
        Object.assign(hers, { move: waves ? 'wave' : hair ? 'hair' : 'idle', smile: waves ? 1 : 0.6 } satisfies Partial<Pose>);
      }
      if (mood === 'cheer') Object.assign(hers, { move: 'cheer', nod: -0.06, smile: 1, brows: 0.7, mouth: 0.35 + 0.3 * beat } satisfies Partial<Pose>);
      // Her cheek in her hand, and the elbow in the other one.
      if (mood === 'worry') Object.assign(hers, {
        right: [-0.08, -0.065, 0.02], rightOut: [-0.5, -1, 0.3], rightTo: [0.05, 1, -0.25], rightPalm: [1, 0, -0.25], left: [-0.1, -0.33, 0.13], leftOut: [0.6, -1, -0.1], leftTo: [-1, 0.1, 0.1], leftPalm: [0, 0.5, -0.8],
        mine: 1, other: 1, near: 1, flat: 1, lean: 0.06, nod: 0.05, tilt: 0.12, smile: -0.3, pity: 1, mouth: 0.12,
      } satisfies Partial<Pose>);
      if (mood === 'hide') {
        // She cannot look, and cannot stop looking either.
        const peeps = Math.sin(time * 1.9) > 0.35 ? 1 : 0;
        Object.assign(hers, {
          right: [-0.05, -0.025, 0.045], rightOut: [-0.7, -1, 0.2], rightTo: [0.3, 1, -0.12], rightPalm: [0.1, 0, -1], left: [0.05 + 0.045 * peeps, -0.025 - 0.06 * peeps, 0.05], leftOut: [0.7, -1, 0.2], leftTo: [-0.3, 1, -0.12], leftPalm: [-0.1, 0, -1],
          mine: 1, other: 1, near: 1, flat: 1, lean: 0.1, nod: 0.12 - 0.1 * peeps, smile: -0.2, pity: 1, mouth: 0.2,
        } satisfies Partial<Pose>);
      }
      if (mood === 'sad') Object.assign(hers, { move: 'sad', right: [-0.085, -0.05, 0.06], rightOut: [-0.7, -0.8, 0.2], rightTo: [0.6, 0.8, -0.15], rightPalm: [0.35, 0.1, -1], mine: 1, near: 1, flat: 1, nod: 0.1, tilt: 0.1, smile: -1, pity: 1 } satisfies Partial<Pose>);
      if (holder === 'fuli') Object.assign(hers, { right: [-0.09, -0.11, 0.105], rightOut: [-0.75, -1, 0.05], mine: 1, near: 1 } satisfies Partial<Pose>);
      if (tells) Object.assign(hers, { move: 'talk', other: 0, lean: 0.02, nod: 0.04 * beat, brows: 0.3 + 0.5 * beat, mouth: chatter } satisfies Partial<Pose>);
      fuli.object.position.y = (away ? 0 : FLOOR) + fuli.pose(hers, 5 + 4 * thrill, holder === 'fuli', dt);
      (holder === 'mama' ? mama : fuli).take(mike);
    },
  };
}
